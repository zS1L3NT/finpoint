# Tests

Install dependencies with `bun install`, then install Chromium with `bunx playwright install chromium`.
On a Linux machine missing browser libraries, use `bunx playwright install --with-deps chromium`.

Two suites live here until ticket T21:

- **The new suite**: `tests/features/` (browser) and `tests/logic/` (domain). Write every new test here.
  It follows the rules in this first part.
- **The old suite**: `tests/core/`, `tests/animations/` and `tests/domain/`. It keeps running unchanged
  until T21 deletes it, together with `tests/component-inventory.ts`, `tests/core/ledger.e2e.ts`, the
  Vite harness (`tests/harness/`) and the old helpers. Its rules are in [Old suite](#old-suite-until-t21).

## The bar for a new test

1. **It acts like a caller.** A browser test drives the app the way a person does. A domain test calls a
   logic function the way the UI does. Both assert only what the caller observes: visible text, roles,
   labels, the URL, focus, and stored rows read back through the app or a logic function. A test asserts
   painted colour only when the decision is about colour.
2. **Selectors are roles, labels and visible text.** `bun run check:tests` fails on test ids, class names,
   `data-*` attributes, XPath and CSS engines, in the test files and in every test helper they import. A
   `.locator()` or a `querySelector` call may take only an ARIA attribute selector, such as
   `[role="dialog"]` or `[aria-label="Amount"]`. A helper that takes a selector argument passes the same
   rule to its callers.
3. **The expected value comes from the requirement**: a number you computed by hand, or the copy the
   decision fixes. Never copy it from the code under test.
4. **Breaking the behaviour turns the test red. Changing the internals keeps it green.** Prove the first
   half with [prove-red](#prove-red).
5. **Titles read `<subject>: <behaviour>`.** Use CONTEXT.md terms with their capitals. A guard ends with
   its decision id: `pending Statement: changing its amount leaves its Records' amounts unchanged (D-064)`.
   That trailing id is the only bracketed code allowed. Tags go in test options, never in the title.
6. **The checker must be able to read the test.** Write `test("literal title", { options }, async () => …)`
   and `test.describe("literal title", () => …)`. Titles are single string literals: no variables,
   concatenation, templates, loops or `test.each`. Options are an object literal. Imports are static. A
   test with `.skip`, `.fixme` or `.fail`, or one inside a skipped describe, guards nothing. The one
   exception: a decision that `docs/decisions.md` marks *broken, to restore* keeps its id on a single
   `test.fixme` (`test.todo` in `bun test`) that states the whole decision. Tests without the id may pin
   the parts that still hold.

## Layout

| Folder | Holds | Runner |
| --- | --- | --- |
| `tests/features/<feature>.e2e.ts` | One file per user-facing feature (the lists, the Record editor, the Dashboard, …) | Playwright, `desktop` and `mobile` projects |
| `tests/logic/<module>.test.ts` | One file per `src/logic` module, plus `backup`, `migrations`, `drive-auth` and `currency` for the `src/data` and `src/lib` seams they test | `bun test` |
| `tests/fixtures/` | The three seeding scenarios as JSON, their generator, and `fixture()` | both |
| `tests/support/` | `browser.ts`, `database.ts`, the adapters, `painted.ts` and `modal-motion.ts` (new suite); everything else there is old-suite | both |
| `tests/proofs/<id>.diff` | Sabotage patches that prove a guard red, and controls it must survive (see [Proof names](#proof-names)) | prove-red |
| `tests/tools/*.test.ts` | Self-tests of `check-tests`, `prove-red` and the mutation map: each planted spoof and the failure it must produce | `bun test` |

The writer slices in `.scratch/pstack-rewrite/research/writer-slices.tsv` fix each file's name and owner.
A file exists only when it has tests.

### One folder, two runs

Motion tests do not get their own folder. A test that samples frames carries `tag: "@motion"` and stays in
its feature's file, beside the plain tests of the same feature. They still run one at a time. Measured on
this Mac on 10 December 2026, with the old suite's motion tests:

| Run | 1 worker | 6 workers |
| --- | --- | --- |
| 15 modal and sheet tests, desktop, `--repeat-each=3`, dev server | 6 of 90 failed | 12 of 90 failed |
| the same, production bundles | 0 of 90 failed | 0 of 90 failed |
| tables, charts, routes and editors on desktop, mobile and tall-desktop, `--repeat-each=2`, production | 120 of 120 passed (13.6 min) | 120 of 120 passed (4.8 min), then 119 of 120 |
| the one test that failed (table refilter interrupted mid-rise), `--repeat-each=12`, production | 12 of 12 passed | 4 of 12 failed |

Production bundles remove most failures, because the dev server compiles on first request. But a test that
catches an animation mid-flight still fails when other workers load the CPU, so the serial run is needed.
Load averages were 6 to 42 during these runs.

- A plain run (`bun run test:e2e`) skips `@motion` tests and runs the rest in parallel on `desktop` and
  `mobile`.
- `PLAYWRIGHT_ANIMATIONS=1` runs only the `@motion` tests of `tests/features`, on the `desktop-motion` and
  `mobile-motion` projects, with one worker each. Pass `--workers=1` as well, as for the old animation
  files.

Writers run browser tests against production bundles, as CI does (see [What to run](#what-to-run)). Dev
servers compile each route on its first request, and under this Mac's and the Windows machine's load
that caused most of the timeouts seen so far: a Windows dev run at 8 workers had 83 failures, and all of
them passed on 1 worker.

## Fixtures and seeding

The seeding seam is a **Dexie store snapshot**: `tests/fixtures/<scenario>.json` is
`{ "database": "finpoint", "stores": { "<store>": [rows] } }`. It contains every store of the current
schema, `meta` and `settings` included. The scenarios are `empty`, `populated` and `dense`. Stable ids
are in `IDS` from `tests/fixtures`.

- `fixture(scenario, stores?)` returns a fresh copy. `stores` replaces whole stores, for a test that needs
  its own rows: `fixture("populated", { records: [...] })`. An unknown store name throws.
- Browser: `import { test, expect } from "../support/browser"`. The automatic `seeded` fixture freezes
  the date at `NOW` (15 October 2026, 12:00 +08:00), opens the app, waits for the app's own first seed,
  and then replaces every store in one transaction. Choose a scenario with
  `test.use({ scenario: "dense" })`. Call `seed(page, fixture(...))` to reseed in the middle of a test.
- Domain: call `workspace(scenario, stores?)` from `tests/support/database` at the top of a file. Before
  each test it sets the system time to `NOW` and writes the snapshot through `db`.
- Both seeders refuse a snapshot whose stores differ from the database's, and the error tells you to
  regenerate. After a schema change, add the store to `STORES` in `tests/fixtures/generate.ts`, then run
  `bun tests/fixtures/generate.ts`.

**The seam is shared with the equivalence harness**, which seeds both apps from the same
`fixture(scenario)`, so the app is seeded one way everywhere. The snapshot goes through the frozen Dexie schema, not through logic functions, so Phase 3 rewrites
cannot change what a test starts from.

### Adapters (ruling D3)

Tests write Records and import Statements through one file each, so a change in Phase 3 touches one
file and no tests:

- `tests/support/record-writes.ts`: `createRecord(record)`, `updateRecord(id, record, revision?)` and
  `createMatchingRecords(details, statementIds)` take a `TestRecord` (title, amount, `datetime` as
  `YYYY-MM-DDTHH:mm`, `categoryId`, and optional people, locations, treatment, Monthly Budget and
  Allocations). When `RecordDraft` replaces `RecordInput`, only `toInput` changes.
- `tests/support/import-statements.ts`: `importStatements({ bank, files })` for DBS, UOB and OCBC, and
  `importStatements({ bank: "Revolut", file, accountId })`.

### Domain tests

- Import only the stable logic functions (architecture-v2 §4, listed in `STABLE` in
  `scripts/check-tests.ts`), plus `db`, `parseImportFile`, `importData` and `exportData` from `@/data`.
  The `imports` check enforces this. A function that is missing from the list waits for its Phase 3
  unit. Do not reach past it.
- `tests/domain/setup.ts` (preloaded by `bunfig.toml`) deletes and reopens the database before every
  test.
- **No free-running timers.** Do not start a `setTimeout`, a `setInterval` or a promise that nothing
  awaits. **A known gap is accepted:** a test that times out fails the run, but its abandoned body
  continues on its own timer. It can then write into the next test's newly opened database. Read the
  first failure of a run first.

## Projects and motion

The new suite runs on the `desktop` (1440×900, dark) and `mobile` (390×844, touch, dark) projects only,
and its `@motion` tests on their one-worker twins `desktop-motion` and `mobile-motion`.
The `tall-desktop`, `light` and `reduced-motion` projects ignore `tests/features`. A test that needs one
of those conditions sets it itself:

- light: `page.emulateMedia({ colorScheme: "light" })`
- reduced motion: `page.emulateMedia({ reducedMotion: "reduce" })`
- tall: `page.setViewportSize({ width: 1920, height: 1440 })`

Then the condition appears where the test reads it, and a project does not run every other test again.

`@motion` is the only tag. A test that calls a frame sampler must carry it (the `motion` check).

The new suite has one frame sampler, `tests/support/painted.ts`. It follows the elements a Locator
names and records what a person sees of each, frame by frame: the painted opacity (its own times
every ancestor's), where it paints, and the scale and rotation its transforms and its ancestors' add
up to, plus the scheduled starts of its own fades. So it does not matter which wrapper the app
animates, and nothing is found by markup.

- `paintedRows(page, items, reveal, { fresh })` records the items `items` names while `reveal` runs,
  until they rest. Items that arrive during `reveal` are followed from their first painted frame: the
  page records every added element, and the Locator is resolved again every few frames to name them.
  With `fresh`, items named before `reveal` are left out.
- `record(page, [locators], reveal, { until })` does the same for several Locators at once, so a test
  can read one element against another (a chip against its dialog).
- `paintedTexts(page, scope, texts, reveal, duration)` follows texts, with every rendered copy.
- `expectPaintedStill`, `restsThroughout` and `asRowSamples` (for `expectVisibleRowCascade`) read the
  recordings.

The old suite's selector-string samplers (`sampleVisibleRowAnimations`, and `expectModalEntrance` and
`expectModalExit` in `tests/support/motion.ts`) are refused to the new suite by the `selectors` check.

Modal motion has one helper: `expectModalMotion(page, modal, { open, close })` from
`tests/support/modal-motion`, where `modal` is a Locator such as
`page.getByRole("dialog", { name: "Edit Account", exact: true })`. It checks the entrance and the exit
with motion, then again under reduced motion. The backdrop is the element painted behind the modal
that covers the viewport, found by walking from the modal. A sheet rests against a viewport edge
and may slide out; a dialog must fade. Annotate the test with the component file that owns the
modal, as `tests/features/accounts.e2e.ts` shows:

```ts
test("Account editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/account.tsx" },
}, async ({ page }) => { … })
```

## Guards

`docs/decisions.md` is the operator's register: 101 decisions, each with an id and an enforcement kind.
Each `browser test` decision needs one guard in `tests/features/*.e2e.ts`. Each `domain test` decision
needs one guard in `tests/logic/*.test.ts`. A guard is the test whose title ends with the id.

`bun run check:tests [check …] [--pending]` runs these checks (all of them by default):

| Check | Fails when |
| --- | --- |
| `guards` | a decision has no running guard, a title names an unknown id, an id is used twice, a guard has the wrong runner, a guard names a `lint` or `review` decision, a skipped, fixme or expected-failure test carries an id, or a *broken, to restore* decision's guard is not one plain `test.fixme` / `test.todo` |
| `titles` | a title is not `<subject>: <behaviour>`, contains a tag, or contains a bracketed code other than the trailing id; a test or describe title is not one string literal; a test is declared in a form the checker cannot read |
| `selectors` | a test, or a test helper it reaches, uses a test id, a class name, a `data-*` attribute, a non-ARIA selector, XPath or a CSS engine, or calls the old suite's selector-string samplers |
| `motion` | a test calls a frame sampler (`support/motion` or `support/painted`), directly, under another name or through a helper, without the `@motion` tag in its options; a hook samples frames; a `tests/core` file reaches either sampler through any chain of imports |
| `imports` | a domain test, or a helper it reaches, imports a logic function outside the stable list (however the import is spelled, including re-exports); any new-suite import is dynamic or unresolvable; a new test reaches an old-suite helper |
| `groups` | a browser test file is in no CI group of its tier or in more than one (a features file belongs to both tiers) |
| `modals` | a component that renders a `Dialog`, `Sheet` or `AlertDialog` has no running `@motion` test, annotated with its file, that awaits `expectModalMotion` from `tests/support/modal-motion` in its own body |
| `proofs` | a file in `tests/proofs` breaks the [proof names](#proof-names), names a decision id that is not in `docs/decisions.md`, is not a patch, or changes a file in `tests/` |

Each error names the file to edit and the change to make. `bun run guards` runs the `guards` check alone.

The checker reads tests with the TypeScript parser, not as text, so a comment never counts as a test, a
tag or a call. A test counts only where it always registers: at the top level of its file or directly
inside a `describe`, never inside a function, loop or condition. Import `test` and `describe` by name,
not as a namespace. It resolves every import with TypeScript's module resolution and this repository's
`tsconfig.json`, so a relative path, any configured path alias and a re-export all get the same verdict.
A local helper that calls a frame sampler counts as a sampler, so the tests that call it need `@motion`.
Call a sampler directly; passing one as a value (to `test.step`, a hook or another function) fails.
A namespace import is rejected only when the module, through its star re-exports, exposes `test` or
`describe`.
A modal test covers its modal only by awaiting `expectModalMotion` as a statement of its own body, not
inside a branch, loop or callback. It walks every test helper the new suite imports, except one audited internal:
`tests/support/motion.ts`, the old suite's frame samplers. They read `data-slot` to pair a modal with
its own backdrop, and tests reach them only through exported functions whose selector arguments are
checked. Its self-tests in `tests/tools/check-tests.test.ts` plant each known spoof and require the
failure it must produce. Run them with `bun test tests/tools`. Add a case there for any new way around a
check.

`--pending` reports a missing guard, missing modal coverage and an unmatched CI group filter as pending
instead of failing. CI runs `bun run check:tests --pending` in the `checks` job until the writer slices
land. T21 removes the flag, and from then on a missing guard fails CI.

## Prove-red

A guard is trusted only after it is proven red. The proof uses the commit that once broke the
behaviour (`broke_in` in the register) or, when there is none, a sabotage patch:

```sh
bun run prove-red -- --patch tests/proofs/D-064.diff --expect "Expected: -25" -- tests/logic/statements.test.ts
bun run prove-red -- --patch e125b609 -- tests/logic/records.test.ts           # revert a fix commit
PLAYWRIGHT_SERVER=production bun run prove-red -- --patch tests/proofs/D-001.diff -- tests/features/lists.e2e.ts --project=desktop
```

The tool:

1. Makes a throwaway worktree of this checkout, including uncommitted and untracked files.
2. Runs the selected tests once green. The selected tests are the ones that ran. Every one must pass,
   with no error outside them. Two tests with the same file, describe path and title (and project) are
   rejected in either run, so one result can never stand in for another; give each test a unique title.
3. Applies the patch, or reverts the commit without its `tests/` changes. A patch that changes
   `package.json`, `bun.lock` or `patches/` reinstalls dependencies from scratch, so a proof can
   take back a dependency patch.
4. Runs the tests again. The same tests must run, and every one must fail on an `expect(...)` assertion.
   A crash, an import or collection error, a timeout, a skip, an interruption or a missing test proves
   nothing. `--expect` adds a required text, but it never replaces these rules.
5. Removes the worktree even when interrupted. On SIGINT or SIGTERM it first stops every process it
   started (the runner, servers, install and build) with all their descendants, and waits for them.

It reads per-test results (Bun's JUnit report, Playwright's JSON report) and prints `PROVEN RED` or
`NOT PROVEN` with the reason for each test. Everything after the second `--` goes to the runner. A
selector that ends in `.test.ts` runs `bun test`; anything else runs Playwright. With
`PLAYWRIGHT_SERVER=production`, which writers use, it builds the bundles before the green run and again
after the patch, and Playwright serves each build. Without it, the tool starts the worktree's dev servers
once. Its self-tests are `tests/tools/prove-red.test.ts`.

A patch must not touch `tests/`. Commit a sabotage patch in `tests/proofs`, named as below. To turn an
old breaking commit into a patch that still applies, write it against today's code:
`git diff HEAD <fix-sha>^ -- <file> > tests/proofs/D-NNN.diff`, then trim it to the breaking hunk.

### Proof names

A proof is named for what it guards, then what it breaks. The `proofs` check enforces the shape.

| Name | Holds |
| --- | --- |
| `<id>.diff` | the main proof: the patch that turns the guard red |
| `<id>-<what it breaks>.diff` | another way to break the same guard, such as `D-093-asterisk.diff` |
| `<id>-control.diff`, `<id>-<what>-control.diff` | a legitimate variant the guard must pass: prove-red with it reports `NOT PROVEN`, every selected test passing after the patch |
| `behaviour-<what it breaks>.diff` | a proof for a behaviour with no id, such as `behaviour-cascade-tail-collapse.diff` |

`<id>` is a decision in `docs/decisions.md` (`D-NNN`, checked to exist) or a behaviour from the browser
or domain inventory (`BB-NNN`, `BD-NNN`), whose test names it in its coverage row. The words are
lowercase and joined by hyphens.

## Ledger replacement

`tests/component-inventory.ts` and `tests/core/ledger.e2e.ts` stay until T21. In the new suite,
`bun run check:tests` replaces them. Ruling D10 keeps three of the ledger's guarantees:

- every browser test file belongs to exactly one CI group (`groups`)
- core never imports the motion sampler (`motion`)
- every modal has entrance and exit coverage, including under reduced motion (`modals`)

The rest of the ledger was bookkeeping: per-test behaviour ids and file and export classification. The
register's guards and prove-red replace it.

## Vite harness drop plan

T21 deletes `tests/harness/` and the `components` area. Before that, four behaviours that only the
harness tests today must have app-route tests:

| Behaviour | Writer |
| --- | --- |
| BB-002 Tab focus stays inside an open dialog, sheet or alert dialog | T14 (`shell`) |
| BB-193 the amount input rejects text and a third decimal, steps by 0.01 and flips its sign | T15 (`record-editor`) |
| BB-195 a combobox reopens during its fade-out | T15 (`editors`) |
| BB-192 the Drive overwrite confirmation animates in and out on Cancel and Replace | T16 (`data`) |

## Mutation testing

`bun run mutation -- <module> [module …]` uses StrykerJS to mutate `src/logic/<module>.ts` and, for each
mutant, runs the domain test files that cover that module. `TARGETS` in `scripts/mutation.ts` lists those
files for every module in `src/logic`, including modules no test file is named after: `pagination` runs
against `filter-params`, `statements` and `settings`, `analytics` against `dashboard`, `records` and
`budgets`, and so on. The behaviour assignments in the writer slices decide the map, and
`tests/tools/mutation.test.ts` fails when a module is missing from it. The script prints the survivors,
writes `test-results/mutation/<module>.json`, and exits 1 below a score of **75%** or when a mapped test
file does not exist yet. The score counts killed and timed-out mutants. It is opt-in and runs on the Mac,
not in CI.

Measurements (StrykerJS 9.6.1, command runner, no coverage analysis, concurrency 4, Mac load average
about 15):

| Module | Tests | Mutants | Score | Wall time |
| --- | --- | --- | --- | --- |
| `pending.ts` | old `pending-badges.test.ts` | 79 | 68.4% | 4.5 s |
| `budgets.ts` | old `budget-spent` and `budget-progress` tests | 253 | 67.2% | 48 s |
| `budgets.ts` | the whole old `tests/domain` | 253 | 73.1% (41 timeouts) | 8 min 19 s |
| `statements.ts` | the new `statements.test.ts` (one guard) | 503 | 8.7% | 27 s |

Stryker runs the whole command once per mutant, so a run against the whole suite costs about 10 times
more than a run against the module's own files and causes timeouts. That is why the script runs each
module against its mapped files only. The bar is set above the old suite's measured 67 to 73% so that the rewrite
must improve on it. A domain writer runs the script for every module it covers and lists in its ticket
Result each survivor it leaves, with the reason (usually an equivalent mutant, such as a changed error
message that no caller reads). It is not a CI job because judging an equivalent mutant needs a person.
The 8.7% row shows that the script reports a module with almost no tests.

## CI

`.github/workflows/ci.yml` runs the plain tests of `tests/features` in four groups of the `core` matrix,
one per browser writer slice: `features-lists` (T14), `features-editing` (T15), `features-workflows` (T16)
and `features-dashboard` (T17). A group with no files yet passes (`--pass-with-no-tests`). The `@motion`
tests run in the `animations` matrix group `features`, one at a time. The `groups` check requires every
features file in exactly one group of each matrix. Split the `features` motion group by slice when it
runs clearly longer than the others. `tests/logic` and the tool self-tests in `tests/tools` run in the
`domain` job with `bun test`. Changes only under `tests/logic/` or `tests/tools/` skip the browser jobs. A
change to `docs/decisions.md` runs the checks.

## What to run

Writers change no app code in Phase 2, so build the app once and test against the production bundles:

```sh
bun run build && bunx vite build --config tests/harness/vite.config.ts     # once, and again after a rebase
PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/<file> --project=desktop --project=mobile
PLAYWRIGHT_SERVER=production PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- tests/features/<file> --workers=1
```

Production runs start their own servers on this checkout's production ports and stop them afterwards.
Each checkout uses its own ports (see [What to run](#what-to-run-1) in the old suite). Use dev servers
(drop `PLAYWRIGHT_SERVER`) only while changing app code.

- Domain: `bun test tests/logic/<module>.test.ts`, or `bun test` for everything.
- Structure: `bun run check:tests --pending`, and `bun test tests/tools` after changing the checker or
  prove-red.

# Old suite (until T21)

Domain and importer tests live in `tests/domain/` and run with `bun test` (Dexie with
in-memory IndexedDB). `tests/domain/setup.ts`, preloaded through `bunfig.toml`, gives every
test a fresh database. A test that times out fails the run, but its abandoned body may still
write into a later test's database, so read a run's first failure first. Everything else here
is the Playwright browser suite.

## Two tiers: core and animations

The folder names the tier. `tests/core/` holds mandatory tests: what renders,
what persists, and what navigation, keyboard, validation, and workflow flows do.
`tests/animations/` holds animation tests: anything that asserts how something
animates (entrances, cascades, fades, frame-by-frame opacity or geometry, reduced-motion
branches). Animation tests run one at a time. Core tests run in parallel.

A test that checks animation behaviour with a frame sampler belongs in animations. Waiting
for animations to finish before reading a value, or polling a functional condition
with `requestAnimationFrame`, belongs in core.

## Areas

Each tier has one file per area. A file exists only if it has tests.

| Area | Covers | Server |
| --- | --- | --- |
| `routes` | Page and route rendering, empty, invalid, static, and detail pages, layout sweeps, loading reveal, card grids and page fades (animations) | app |
| `tables` | Record, Statement, and Allocate tables: filters, pagination, selection, grouping, row entrances (animations) | app |
| `editors` | Create and update dialogs and their fields, long content, archiving edits | app |
| `sheets` | Search and confirmation sheets, held-IndexedDB loading, pending queue search | app |
| `modals` | App modal surfaces, backdrops, dropdown and select scroll behaviour, exit fades (animations) | app |
| `navigation` | Back button, history, browser traversal, workflow tabs | app |
| `keyboard` | Keyboard-only flows, sidebar shortcut, chrome buttons | app |
| `workflows` | Allocation, duplicates, importer, settings, sync, backup and reset | app |
| `charts` | Chart values, tooltips, drills, containment, chart transitions (animations) | app |
| `components` | Everything served by the Vite component harness | harness |
| `helpers` | Self-tests of test helpers (`date-only` in core, `assertion-probes` in animations) | both |
| `ledger` | The behaviour ledger (`ledger.e2e.ts`), core only | none |

Harness tests and app tests never share a file. Every harness-based test goes in
`components` (or `helpers`).

## What to run

Local runs use dev servers on this checkout's own ports, so parallel worktrees never test
each other's code. `tests/support/servers.ts` derives four ports from the checkout's path
(dev app and harness, then production app and harness) and is the only place ports are
chosen. A run starts the dev servers itself and stops them afterwards. To keep them warm
between runs, start `bun run test:servers` in another terminal; runs then reuse them. Dev
servers send an `x-finpoint-checkout` header, and a run refuses any server on its ports that
names another checkout or none, failing with the port and what to do. Set
`FINPOINT_TEST_PORT=<port>` to move this checkout to that port and the next three when its
derived block clashes with another process. `npm run dev` keeps port 5173 for Google OAuth;
the suite never uses it.

- `bun run test:e2e` — core tests, 1 worker. All Playwright arguments pass through: file
  paths, `--grep`, `--project`, `--workers`, `--headed`.
  `PLAYWRIGHT_WORKERS` (a number or a percentage such as `50%`) sets the same worker count.
- `PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- tests/animations/<file> --workers=1` —
  animation tests, always one worker.

Run the files and projects that exercise what you changed. The whole suite runs in CI.

## CI

`.github/workflows/ci.yml` runs on every pull request, on pushes to `main`, and on demand.
Its first job, `changes`, lists the changed files and skips what they cannot affect:
Markdown, `docs/` and `.scratch/` changes run nothing, and
`tests/domain/` changes skip the browser tests. A skipped job still reports as passing, so
required checks never wait. When the changed files cannot be worked out (a manual run, or
a push whose previous commit is unknown), everything runs. Each job is a GitHub check:

- `checks`: `bun lint:check`, `bun types:check`, `bun run types:e2e`.
- `domain`: `bun test`.
- `core (<group>)`: one job per group of core files, on all five projects with two
  workers, against frozen production bundles on the checkout's production ports.
- `animations (<group>)`: the same for animation files, with one worker.
- `core` and `animations`: pass only if every group of their tier passed. They merge the
  groups' blob reports into one HTML report, uploaded as the `playwright-report-core` or
  `playwright-report-animations` artifact, and annotate failures on their lines.

Groups are named by area so a red job says what broke, and balanced by run time so no
job holds up the rest. Each job spends about 1.5 minutes on setup (dependencies, Chromium,
builds) before its tests. A whole run took 6.5 minutes (25 October 2026):

| Tier | Group | Files | Runs | Tests |
| --- | --- | --- | --- | --- |
| core | `pages` | routes | 74 | 4.4 min |
| core | `flows` | navigation, workflows | 90 | 4.7 min |
| core | `editing` | editors, modals, keyboard | 57 | 3.0 min |
| core | `data` | charts, tables | 60 | 3.3 min |
| core | `components` | components, sheets, helpers, ledger | 99 | 4.2 min |
| animations | `tables` | tables | 40 | 4.5 min |
| animations | `editing` | editors, modals, sheets | 24 | 3.9 min |
| animations | `display` | charts, routes, components, helpers | 38 | 4.4 min |

A new browser test file must join exactly one group in `ci.yml`; the ledger fails
otherwise. Rebalance when a group's job runs clearly longer than the others: the
per-file run times are in each job's log.

Core is 380 runs on all five projects and animations 102 (25 October 2026).

## Equivalence: did anything visible change?

`bun run equivalence -- --base <ref>` (default `main`) answers that for a refactor. It
compares every screen of this checkout against `<ref>`: each route × the `empty`,
`populated` and `dense` workspaces × desktop (1440×900) and mobile (390×844) × dark and
light, plus the state one click opens (each create button, row click, filter control,
Dashboard drill, and the Edit and open buttons of the Record and Statement previews) and
the notifications a screen raises. The cases are data in `tests/equivalence/cases.ts`; add
a case there when a route, a first-click surface or a notification appears. The report
prints the case counts by kind from that file.

- Every case names what the user must see before it is captured: the heading, a fixture
  row, a count or the intended empty state, and for a click the dialog, sheet or listbox it
  opens or changes (a Sight can require `checked: true`). Both apps must show it, answer
  with the expected status (200, or 404 for the not-found case) without redirecting, raise
  no uncaught exception and let the network go quiet. A click case fails when everything it
  expects already shows before the click, unless the case sets `already` with the reason.
  If any of that fails, the case fails as an error, not as a difference.
- The base gets a detached worktree, its own `bun install --frozen-lockfile` and a
  production build in `~/.cache/finpoint-equivalence/<sha>`, reused while that commit's
  folder holds `.equivalence-ready`. A lock per commit (`<sha>.prepare.lock` beside it) lets
  one run prepare or delete the folder while others wait, and the marker is renamed into
  place only after the build succeeds. Delete the folder with `git worktree remove` to
  rebuild. This checkout is built for production on every run; `--no-build` reuses its last
  build. A second run in the same checkout is refused while the first holds
  `test-results/.equivalence-run.lock`. Each lock is taken in one atomic step (`lock.ts`:
  the owner record is written first, then hard-linked into place) and released only by the
  holder of its token; `tests/tools/equivalence-lock.test.ts` races two processes on it.
- Both apps run `next start` on 127.0.0.1, on the production app port that
  `tests/support/servers.ts` derives for each checkout's path. Both port blocks are checked
  before anything is built: `checkPortBase` refuses any block, derived or set through
  `FINPOINT_TEST_PORT`, that would use 5173, 5174, 5273 or 5274, and the run exits 2. The
  run stops both servers when it ends.
- Both apps are seeded the same way, through the frozen Dexie schema only: the store rows of
  `fixture(scenario)` from `tests/fixtures` replace the database the app created. Nothing in
  `tests/equivalence/` imports app code or `tests/support`.
- Each case pins the date (15 October 2026, Singapore), reduces motion, skips Next's link
  prefetches, and only after the expected state shows waits for fonts and a quiet network.
  Every step, the click included, runs at the case's own viewport. A Sight marked
  `on: "desktop"` or `on: "mobile"` is checked on that viewport only.
- Three comparisons per case, each exact: `ARIA`, the whole page's accessibility tree;
  `pixels`, a screenshot of the declared viewport (antialiasing included, no threshold),
  both taken at the case's own size and authoritative; and `full-page`, a screenshot after
  the viewport grows to the page's height so content below the fold is compared too. Each is
  retaken until two in a row are identical. Growing the viewport changes height-dependent
  layout and can close an open select, so `full-page` only adds to the other two. Chromium
  runs with `--disable-partial-raster`: a tile repainted in part can differ by one unit at a
  rounded corner from one painted whole, and which tiles are repainted in part depends on
  when data arrived, so without the flag the same screen differed from load to load.
- While a modal (a dialog, sheet, menu or select) is open, the capture first waits until
  the set of background nodes it hides stops changing, then compares the whole page's tree,
  so a background the modal leaves reachable to a screen reader is a difference.
- Toasts close on a real-time timer. A route or click case waits for every toast to close
  and compares the text each toast showed, appended to the ARIA snapshot. A notification
  case (`toast …`) hovers its toast so it stays open and captures it on screen, with its
  accessibility state in the ARIA snapshot.
- The report is `test-results/equivalence/report.md`. Its first table lists the cases that
  failed to run; the second lists each differing case, which comparisons differ, and links
  to the base (`expected`, `pixels-base`, `full-page-base`), head (`actual`, `pixels-head`,
  `full-page-head`) and `diff` images. Playwright's HTML report is `test-results/equivalence/html/index.html`.
- Exit 0: every selected case ran once and every difference is allowed. Exit 1: a
  difference no entry allows. Exit 2: a case timed out, errored or was skipped, a result is
  missing, or the run itself failed; no allowlist can excuse that. `--allow <file>` names a
  JSON array of `{ "case": "...", "kind": "ARIA" | "pixels" | "full-page", "reason": "..." }`,
  such as `[{ "case": "route records · * · mobile-*", "kind": "pixels", "reason": "Restores
  the wider filter bar (#91)" }]`; `*` matches any text. The report lists entries that matched
  nothing.
- An approved copy change is declared on its case, not in an allowlist: `copy` in
  `tests/equivalence/cases.ts` names the decision, the role, the exact old name (base) and the
  exact new name (head), and optionally the region the screenshots paint over. The capture
  fails unless the base shows the old copy and the head the new, reads exactly those role-and-name
  pairs as one in the ARIA comparison, and paints over only their regions (whose box and text
  must still match across both apps). Everything else in the case compares exactly, so an
  unrelated heading in the same dialog is still a difference, and a head copy other than the
  approved one is a failed case.
- `--workers <n>` (default 6), `--grep <text>` (a case-id filter) and `--timeout <ms>` (the
  per-case limit, default 180000) pass to Playwright.

What the harness cannot see is listed in `tests/equivalence/README.md`.

Base captures are written fresh on every run and never committed: screenshots differ between
operating systems and fonts, so both sides must come from the same machine in the same run.

## Projects and tags

The projects are `desktop` (1440×900, dark), `mobile` (390×844 with touch, dark),
`tall-desktop` (1920×1440, dark), `light` (1440×900, light), and `reduced-motion`
(1440×900, dark, reduce). Desktop and mobile run every case except the ones tagged
away from them. Tall-desktop, light, and reduced-motion run only cases tagged for
them. `helpers` and `ledger` files run in desktop only. `PLAYWRIGHT_FULL_MATRIX=1`
drops the tag filters for a release run. `PLAYWRIGHT_BROWSERS=all` adds `firefox`
and `webkit` (install them first with `bunx playwright install --with-deps firefox webkit`).

Tags, and nothing else: `@tall`, `@tall-only`, `@light`, `@reduced-motion`,
`@mobile-only`, `@desktop-only`. Tag a test `@light` if it asserts painted colour
and `@reduced-motion` if it asserts a reduced-motion branch. The ledger coverage check
fails if a test carries an unknown tag or if a test opts out of both desktop and
mobile at once. A CLI `--grep` combines with (not instead of) each project's tag
filter, so running an untagged case on light or reduced-motion needs
`PLAYWRIGHT_FULL_MATRIX=1`.

OAuth on the test ports is not supported and not needed: the suite runs signed out, and
financial data never touches the auth broker.

## Titles and tags

Test and step titles read `<subject>: <behaviour>`. The subject is a short lowercase
noun phrase naming the component, page, or flow under test, using CONTEXT.md domain
terms (`Record`, `Statement`, `Budget`, `Monthly Budget`, `Account`, `Category`,
`Pending Statement`, `Allocation`) with their capitals everywhere else lowercase.
Quoted labels keep their on-screen spelling. The behaviour is a present-tense
lowercase sentence saying what is proven. Grouped tests (several steps, one seed)
use `<subject>: <present-tense summary of the steps>`. Titles carry no bracketed
codes, no dotted prefixes, and no implementation phrasing. Loop-generated titles keep
their template variables and stay unique across the suite; a loop value that becomes the
subject follows the same rules (`Account editor`, `Records table`), with a separate display
field when assertions need a different spelling. Renaming a title means renaming its ID in
`component-inventory.ts` too; the ledger fails otherwise. There are no
`test.describe` wrappers except to scope `test.use` (for example a harness section);
the folder already names the tier and the file names the area.

The behaviour ledger is `tests/component-inventory.ts` plus the checks in
`tests/core/ledger.e2e.ts`. It parses static `test` and `test.step` titles,
including ones generated by static `for…of` loops, and requires every mapped test ID
to resolve to exactly one executable test. The tier guard fails if a `core/` file
imports `support/motion`.

## Fixtures

Import `test`, `expect`, and `seedWorkspace` from `../support/fixtures`. Request the `workspace` fixture
for automatic seeding, with `test.use({ workspaceScenario: "dense" })` when needed. Alternatively call
`await seedWorkspace(page, "empty")` explicitly. Scenarios are `empty`, `populated`, and `dense`;
`support/data.ts` exports stable `IDS`. Seeding replaces real IndexedDB data in the test context after
application boot and reloads. It does not add a production endpoint or use Google services.

The test clock pins `Date` while browser timers, `performance`, and `requestAnimationFrame` remain native.
Use the shared Date-only helper to change the calendar date, including before navigation or reload.
Do not use Playwright's clock in these tests. Its replacement animation callbacks run on timers instead of browser paint frames.
Motion assertions need native frames to measure the rendered entrance.

## Rendered assertions

Functional helpers live in `support/assertions.ts`:

- `expectVisibleBackdrop(page)` checks viewport coverage and the rendered background's alpha and opacity.
- `expectPointerCursor(button)` checks that a visible, enabled control computes to `cursor: pointer`.
  Test keyboard activation and the resulting behaviour separately.
- `expectDropdownPreservesScroll(page, open, scrollContainer?)` checks existing overflow styles, layout
  width and real pointer scrolling after opening the menu. Desktop uses wheel input; mobile uses a
  trusted touch swipe. The fixture must have enough content to scroll.
  Pass the app's existing scroll container when it owns scrolling instead of the document.

Frame samplers live in `support/motion.ts` and must never be imported from `core/`:

- `sampleVisibleRowAnimations(page, selector, reveal)` collects every matching element occupying the
  viewport during requestAnimationFrame samples, including initially transparent rows. It returns text
  labels, opacity, transforms, overflow and animation start times for diagnostics.
- `expectVisibleRowCascade(samples, minimumRows)` requires every sampled row to enter and settle, with
  staggered progress. Pass at least `13` for the tall-desktop regression. Never slice the rows to twelve.
- `expectReducedRowMovement(samples, minimumRows)` is for reduced-motion rows. It requires real laid-out content, settled opacity, no native positional animation, and no interpolated or replayed movement. Motion may snap the initial positional pose to its final pose while retaining an opacity fade.
- `expectPopupEntrance(page, open)` installs frame sampling before `open()`. It checks the whole popup's
  entrance, stable initial child transforms/opacity, and transient overflow against settled overflow.
  Tall mobile content may remain scrollable. Use it for opening an editor before revealing conditional fields.

Sampling callbacks must act in the current document: click a client-side navigation link, open a popup,
or reveal data. A full `page.goto` or reload destroys the sampler and fails the test. Choose a selector
whose matching rows are absent before reveal, so existing content is not mistaken for a new entrance.
Row sampling observes at least 400ms; popup sampling observes at least 1 second to catch delayed initial children. Both require 200ms of stable rendered values after active animations finish.
After the action completes, a 10-second deadline fails if content never appears or never settles.
Wait for hydration and relevant live data before calling a helper. The helper waits for fonts and existing finite animations before sampling.
Frame sampling starts before the action. Missing, disappearing, and undersampled elements fail the assertion.
The sampler records CSS `transform`, `translate`, `scale`, and `rotate` separately and normalises identity transforms.
It excludes elements hidden by CSS clipping, including Base UI native selects. It keeps opacity-zero entrances observable and leaves application animations enabled.
The popup helper checks that reduced motion suppresses movement and leaves the popup fully visible.
Attach returned samples with `test.info().attach` when diagnosing a failure.

Area helpers shared by one area's files live in `tests/support/<area>.ts`
(`charts`, `editors`, `sheets`, `tables`). Helpers used by a single destination file
stay local to that file.

Sheet loading tests hold real IndexedDB transactions and observe the application's pending native
read requests. Dexie can answer a warm query from memory, so these tests invalidate its table cache
through the installed storage-mutation protocol before requiring a delayed read. The fixture changes
no stored values or rendered results. A blocked independent probe alone does not prove the UI is waiting.

Run `bun run types:e2e` to check browser tests, shared assertions, the Vite harness, and Playwright configuration.
Run `bun lint:check` for a read-only Biome check, including browser tests.
The application type check remains `bun types:check`.

Configuration follows the [Playwright configuration guide](https://playwright.dev/docs/test-configuration)
and [web server lifecycle guide](https://playwright.dev/docs/test-webserver), plus the installed Next.js
Playwright guide under `node_modules/next/dist/docs/01-app/02-guides/testing/playwright.md`.

Keep cases under `tests/core/` and `tests/animations/` with the `.e2e.ts` suffix. Bun's unit test discovery must not collect them.
Playwright records failure screenshots and retains failure traces under `test-results/adhoc`,
and writes the HTML report to `playwright-report/adhoc`; both directories are ignored. Open the
report with `bunx playwright show-report playwright-report/adhoc`, or download a CI report
artifact and open its folder the same way. Open a trace with
`bunx playwright show-trace test-results/adhoc/<case>/trace.zip`.

Grouped tests trade per-case isolation for wall-clock time. Each group keeps one seed and one
browser context; steps re-navigate only where state would leak (documented per group), and
history-dependent groups reset `localStorage` between steps. Destructive paths, held-IDB races,
and differing history/fixture contracts stay standalone. A step failure aborts its group's later steps, so a red group
may hide additional failures behind the first; re-run the containing test after fixing the
first failure. Per-group timeouts are bounded sums of the steps' legitimate waits;
the global timeout, single ad-hoc worker, and zero-retry policy are unchanged.

The shared Select adapter discovers labels from literal `SelectItem` descendants, including groups
and arrays. Custom components wrapping items and Radix-only content properties are not supported;
current application consumers use plain items and the adapter's supported placement properties.

For a local run against frozen production bundles, as CI does, run `bun run build` and
`bunx vite build --config tests/harness/vite.config.ts`, then
`PLAYWRIGHT_SERVER=production bun run test:e2e` for core tests, adding
`PLAYWRIGHT_ANIMATIONS=1` and `--workers=1` for animation tests. Production runs always start
their own servers on the production ports and stop them afterwards; a taken port fails the run.
This avoids development reloads changing source while animation frames are sampled.
