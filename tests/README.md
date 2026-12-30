# Tests

Install dependencies with `bun install`, then install Chromium with `bunx playwright install chromium`.
On a Linux machine missing browser libraries, use `bunx playwright install --with-deps chromium`.

The suite is `tests/features/` (browser) and `tests/logic/` (domain). Write every new test there.
`tests/tools/` tests the tools that check and prove it, and `tests/equivalence/` compares screens
between two builds (see [Equivalence](#equivalence-did-anything-visible-change)).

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
| `tests/features/<feature>.e2e.ts` | One file per user-facing feature (the lists, the Record editor, the Dashboard, …) | Playwright, `desktop` and `mobile` projects; `@motion` tests on `desktop-motion` and `mobile-motion` |
| `tests/logic/<area>.test.ts` | One file per area of `src/logic` and `src/core` (`TARGETS` in `scripts/mutation.ts` maps each module to its files), plus `backup`, `migrations`, `drive-auth` and `currency` for the `src/data` and `src/lib` seams they test, and the recordings `*.base.json` (see [Baselines](#baselines-from-git)) | `bun test` |
| `tests/fixtures/` | The three seeding scenarios as JSON, their generator, and `fixture()` | both |
| `tests/support/` | `browser.ts` and `database.ts` (the seeders), the adapters, the frame samplers (`painted.ts`, `painted-series.ts`, `motion.ts`, `modal-motion.ts`) and the helpers shared by one feature's files | both |
| `tests/proofs/<id>.diff` | Sabotage patches that prove a guard red, and controls it must survive (see [Proof names](#proof-names)) | prove-red |
| `tests/tools/*.test.ts` | Self-tests of `check-tests`, `prove-red`, the mutation map, the equivalence lock, the test servers and the lint plugins: each planted spoof and the failure it must produce. `tests/tools/lint-fixtures/` holds the code of each lint rule's real past mistake (`<id>.tsx` per decision; `layer-*`, `routes-*` and `double-cast-*` for the other rules) | `bun test` |
| `lint/*.grit` | One Biome plugin per decision guarded by a *lint rule* (`D-NNN.grit`), and the plugins for STYLE rules without a decision id: routes, double-cast, allocator, spelling and the rest of `docs/agents/enforcers.md` (see [Lint rules](#lint-rules)) | `bun lint:check` |

A file exists only when it has tests.

### One folder, two runs

Motion tests do not get their own folder. A test that samples frames carries `tag: "@motion"` and stays in
its feature's file, beside the plain tests of the same feature. They still run one at a time: a test that
catches an animation mid-flight fails when other workers load the CPU. Measured on this Mac on 10 December
2026 with the first suite's motion tests (since deleted), a dev server failed 6 of 90 runs on 1 worker and
12 of 90 on 6, and production bundles failed none of 90 on either; but one table-refilter test still failed
4 of 12 on 6 workers with production bundles and 0 of 12 on 1.

- A plain run (`bun run test:e2e`) skips `@motion` tests and runs the rest in parallel on `desktop` and
  `mobile`.
- `PLAYWRIGHT_ANIMATIONS=1` runs only the `@motion` tests of `tests/features`, on the `desktop-motion` and
  `mobile-motion` projects, with one worker each. Pass `--workers=1` as well, as CI does.

Run browser tests against production bundles, as CI does (see [What to run](#what-to-run)). Dev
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
- Both seeders refuse a snapshot whose stores differ from the database's, and the error names the
  stores. After a schema change, add the store, with its rows, to each of the three JSON files by
  hand: they are the source of the fixtures.

**The seam is shared with the equivalence harness**, which seeds both apps from the same
`fixture(scenario)`, so the app is seeded one way everywhere. The snapshot goes through the frozen Dexie schema, not through logic functions, so a rewrite of the logic
cannot change what a test starts from.

### Adapters

Tests write Records and import Statements through one file each, so a change to the logic's write
API touches one file and no tests:

- `tests/support/record-writes.ts`: `createRecord(record)`, `updateRecord(id, record, revision?)` and
  `createMatchingRecords(details, statementIds)` take a `TestRecord` (title, amount, `datetime` as
  `YYYY-MM-DDTHH:mm`, `categoryId`, and optional people, locations, treatment, Monthly Budget and
  Allocations). It builds the logic's `RecordDraft` in `toDraft`; a change to that type changes only this file.
- `tests/support/import-statements.ts`: `importStatements({ bank, files })` for DBS, UOB and OCBC, and
  `importStatements({ bank: "Revolut", file, accountId })`, where `file` is one file or several.

### Domain tests

- Import only the stable logic and core functions (listed in `STABLE` in `scripts/check-tests.ts`), plus the
  frozen data seams `src/data/db.ts`, `src/data/export-import.ts`, `src/data/google-drive.ts` and `src/data/snapshot-hash.ts`. The
  `imports` check enforces this. Test an internal function through a listed one; do not reach past the
  list. Adding a name to it changes the seam between tests and logic, so say so in the change.
- `tests/logic/setup.ts` (preloaded by `bunfig.toml`) deletes and reopens the database before every
  test.
- **No free-running timers.** Do not start a `setTimeout`, a `setInterval` or a promise that nothing
  awaits. **A known gap is accepted:** a test that times out fails the run, but its abandoned body
  continues on its own timer. It can then write into the next test's newly opened database. Read the
  first failure of a run first.

## Projects and motion

The suite runs on the `desktop` (1440×900, dark) and `mobile` (390×844, touch, dark) projects only,
and its `@motion` tests on their one-worker twins `desktop-motion` and `mobile-motion`. A test that
needs another condition sets it itself:

- light: `page.emulateMedia({ colorScheme: "light" })`
- reduced motion: `page.emulateMedia({ reducedMotion: "reduce" })`
- tall: `page.setViewportSize({ width: 1920, height: 1440 })`

Then the condition appears where the test reads it, and a project does not run every other test again.

`@motion` is the only tag. A test that calls a frame sampler must carry it (the `motion` check).

The suite's frame sampler is `tests/support/painted.ts`. It follows the elements a Locator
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

`tests/support/motion.ts` holds `expectVisibleRowCascade`, which reads the samples `asRowSamples`
returns, and `expectPopupEntrance`, which a helper self-test uses. Both are samplers for the `motion`
check, so a test that calls either carries `@motion`.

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

`docs/decisions.md` is the operator's register: 103 decisions, each with an id and an enforcement kind.
Each `browser test` decision needs one guard in `tests/features/*.e2e.ts`. Each `domain test` decision
needs one guard in `tests/logic/*.test.ts`. A guard is the test whose title ends with the id. Each
`lint rule` decision needs one plugin (see [Lint rules](#lint-rules)); `review` decisions have no check.

`bun run check:tests [check …]` runs these checks (all of them by default):

| Check | Fails when |
| --- | --- |
| `guards` | a decision has no running guard, a title names an unknown id, an id is used twice, a guard has the wrong runner, a guard names a `lint rule` or `review` decision, a skipped, fixme or expected-failure test carries an id, a *broken, to restore* decision's guard is not one plain `test.fixme` / `test.todo`, or a *lint rule* decision has no plugin in `lint/` whose messages end with its id, wired in a `plugins` array of `biome.json` |
| `titles` | a title is not `<subject>: <behaviour>`, contains a tag, or contains a bracketed code other than the trailing id; a test or describe title is not one string literal; a test is declared in a form the checker cannot read |
| `selectors` | a test, or a test helper it reaches, uses a test id, a class name, a `data-*` attribute, a non-ARIA selector, XPath or a CSS engine, or finds elements by DOM shape with `getElementsByTagName` or `document.links` |
| `motion` | a test calls a frame sampler (`support/motion` or `support/painted`), directly, under another name or through a helper, without the `@motion` tag in its options; a hook samples frames |
| `imports` | a domain test, or a helper it reaches, imports a logic function outside the stable list (however the import is spelled, including re-exports); any import is dynamic or unresolvable |
| `groups` | a browser test file is in no core CI group or in more than one; a file with `@motion` tests is in no animations group or in more than one; a file without them is in one; a group filter matches no file |
| `pages` | an `app/**/page.tsx` other than `privacy` and `terms` does not start with `"use client"`; `privacy` or `terms` does; a page's default export takes a parameter other than a dynamic route's `{ params }` (or is not a function the check can read) |
| `modals` | a component that renders a `Dialog`, `Sheet` or `AlertDialog` has no running `@motion` test, annotated with its file, that awaits `expectModalMotion` from `tests/support/modal-motion` in its own body |
| `proofs` | a file in `tests/proofs` breaks the [proof names](#proof-names), names a decision id that is not in `docs/decisions.md`, is not a patch, changes a file in `tests/`, or no longer applies to the working tree (`git apply --check`) |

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
inside a branch, loop or callback. It walks every test helper the suite imports, except one audited internal:
`tests/support/motion.ts`, whose frame measurements read `data-slot` to pair a popup with its own
backdrop. Tests reach it only through exported functions. Its self-tests in `tests/tools/check-tests.test.ts` plant each known spoof and require the
failure it must produce. Run them with `bun test tests/tools`. Add a case there for any new way around a
check.

A missing guard, a modal with no `@motion` test and a CI group filter that matches no file all fail the
check. CI runs `bun run check:tests` in its `checks` job.

## Lint rules

A decision that `docs/decisions.md` guards with a *lint rule* gets one Biome plugin, `lint/D-NNN.grit`. Its
diagnostic message ends with `(D-NNN)`, and `biome.json` lists it in the `plugins` array of an override whose
`includes` is the rule's scope (a decision about copy in components must not fire in `src/logic`). The
header comment of each plugin names the decision, the spellings it catches and its scope. To add one:

1. Keep the code of a real past mistake in `tests/tools/lint-fixtures/D-NNN.tsx` and add the rule to `RULES`
   in `tests/tools/lint-rules.test.ts`. The test requires the plugin to flag the fixture and to stay silent
   on the file it came from as it is today. Spellings no past commit shows go in `WRITTEN`, as flagged and
   unflagged lines.
2. Add the sabotage patch `tests/proofs/D-NNN-lint-off.diff`, which takes the plugin out of `biome.json`.
3. Write the plugin and wire it. `bun run guards` fails for a *lint rule* decision with no plugin ending in
   its id, or with one that no `plugins` array lists.

`bun lint:check` runs the plugins with the rest of Biome, so CI's `checks` job enforces them.

Rules that are not decisions follow the same proof. They are Biome's `noRestrictedImports` (the layer
rule: `app/**` and `src/**` outside `src/logic`, `src/data` and `app/providers.tsx` import no `@/data/*`,
`src/data` imports no logic, component, hook or `app/` path, and `src/core` and `src/mcp` none of these nor Dexie or the current base currency), `useImportType`,
`useFilenamingConvention` (kebab-case), `lint/routes.grit` (no typed route paths),
`lint/double-cast.grit` (no `as unknown as` in UI), `lint/allocator.grit` (no "Allocator" in visible copy),
`lint/spelling.grit` (British spelling), `lint/plural.grit` (counted nouns through `pluralize`),
`lint/sync-state.grit` (one name for the sync state), `lint/react-types.grit` (`React.X` types),
`lint/validation-error.grit` (no hand-built error maps), `lint/core-clock.grit` (no clock or random value in `src/core`), `lint/motion.grit` (duration and easing classes),
`lint/type-scale.grit` (`tracking-tight` and 11px text), `lint/create-action.grit` (Create and Edit names)
and `lint/budget-amount.grit` (Budget amount, never limit or target). Each has past-mistake fixtures or written cases
in `tests/tools/lint-rules.test.ts` and a `tests/proofs/behaviour-*-off.diff` that turns it off; the `pages`
check has its cases in `tests/tools/check-tests.test.ts`.

## Baselines from git

A refactor that must keep every old answer records those answers first. Two examples are
`tests/support/filter-params-baseline.ts` (the list filters: `tests/logic/filter-params.base.json`) and
`tests/support/sync-presentation-baseline.ts` (the sync card and sidebar copy:
`tests/logic/sync-presentation.base.json`). Each script lifts the old rules out of the old sources as
written, strips their types with `typescript.transpileModule`, runs them over every input the old code
read, and writes the answers as JSON. Its domain test then holds the new code to each recorded row.
A third, `tests/support/suggestions-baseline.ts` (the learned Record suggestions:
`tests/logic/suggestions.base.json`), has too much logic to lift: it runs the old sources whole, from a
scratch `git archive` of the commit, over the workspaces and questions of
`tests/support/suggestions-recording.ts`, which the domain test asks of the new code.

- At the base commit, `bun tests/support/<name>-baseline.ts` writes the recording.
- After the refactor, `--rev <sha>` reads the old sources from git instead, so the recording can be
  rebuilt without checking the old commit out.
- `--check` regenerates the recording in memory and fails when the committed file differs, so a recording
  cannot drift from the commit it names.
- The scripts are in the `ADAPTERS` set of `scripts/check-tests.ts`, which lets them import changing logic.

## Prove-red

A guard is trusted only after it is proven red. Nothing in CI checks this: the proof is run by hand, and a
reviewer asks for it. It uses the commit that once broke the behaviour or, when there is none, a
sabotage patch:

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

`<id>` is a decision in `docs/decisions.md` (`D-NNN`, checked to exist) or a behaviour id (`BB-NNN`, `BD-NNN`)
kept from the rewrite's behaviour inventory. The words are lowercase and joined by hyphens.

## Mutation testing

`bun run mutation -- <module> [module …]` uses StrykerJS to mutate `src/logic/<module>.ts` (`src/core/<module>.ts` for `core/<module>`, `src/mcp/<module>.ts` for `mcp/<module>`) and, for each
mutant, runs the domain test files that cover that module. `TARGETS` in `scripts/mutation.ts` lists those
files for every module in `src/logic`, `src/core` and `src/mcp`, including modules no test file is named after: `pagination` runs
against `filter-params`, `statements` and `settings`, `analytics` against `dashboard`, `records` and
`budgets`, and so on. `tests/tools/mutation.test.ts` fails when a module is missing from the map. The script
prints the survivors, writes `test-results/mutation/<module>.json`, and exits 1 below a score of **75%**
or when a mapped test file does not exist yet. The score counts killed and timed-out mutants. It is opt-in
and runs on the Mac, not in CI, because judging an equivalent mutant needs a person.

A change to `src/logic` or `src/core` runs the script for every module it touches and lists each survivor it leaves in
its report, with the reason (usually an equivalent mutant, such as a changed error message that no caller
reads). Measured on this Mac on 17 December 2026 (StrykerJS 9.6.1, command runner, no coverage analysis,
concurrency 4, load average 7 to 10):

| Module | Tests | Mutants | Score | Wall time |
| --- | --- | --- | --- | --- |
| `incomplete-records.ts` | `incomplete-records.test.ts` | 79 (62 detected) | 78.5% | 7 s |

Stryker runs the whole command once per mutant, so a run against the whole suite costs about 10 times
more than a run against the module's own files and causes timeouts. That is why the script runs each
module against its mapped files only.

## CI

`.github/workflows/ci.yml` runs on every pull request, on pushes to `main`, and on demand. Its first job,
`changes`, lists the changed files and skips what they cannot affect: Markdown, `docs/` and `.scratch/`
changes run nothing (except `docs/decisions.md`, which the guards read), and changes only under
`tests/logic/` or `tests/tools/` skip the browser tests. A skipped job still reports as passing, so
required checks never wait. When the changed files cannot be worked out (a manual run, or a push whose
previous commit is unknown), everything runs. Each job is a GitHub check:

- `checks`: `bun lint:check`, `bun types:check`, `bun run types:e2e` and `bun run check:tests`.
- `domain`: `bun test`, which runs `tests/logic` and `tests/tools`.
- `core (<group>)`: one job per group of browser files, running their plain tests on `desktop` and
  `mobile` with two workers, against the frozen production bundle.
- `animations (<group>)`: the same files' `@motion` tests on the two motion projects, one worker.
- `core` and `animations`: pass only if every group of their tier passed. They merge the groups' blob
  reports into one HTML report, uploaded as the `playwright-report-core` or `playwright-report-animations`
  artifact, and annotate failures on their lines.

Every browser file joins exactly one `core` group, and a file with `@motion` tests also one `animations`
group; the `groups` check enforces both. Groups are named by the files they hold and balanced by run time,
so no job holds up the rest. Each job spends about 1.5 minutes on setup (dependencies, Chromium, the build)
before its tests.

Group sizes come from local timings (this Mac, 15 December 2026, production bundle): every file's plain
tests on `desktop` and `mobile` with 4 workers (10 minutes), and its `@motion` tests on the two motion
projects with 1 worker (11 minutes). "Test time" is a file's run times added up.

| Tier | Group | Files | Test time |
| --- | --- | --- | --- |
| core | `editing-and-lists` | record-editor, lists | 485 s |
| core | `shell-and-budgets` | shell, budgets | 481 s |
| core | `dashboard-and-editors` | dashboard, editors | 460 s |
| core | `workflows-and-previews` | workflows, previews, accounts, test-helpers | 463 s |
| core | `data-and-directories` | data, statements, statement-rules, records, categories, settings, charts, importer | 448 s |
| animations | `helpers-and-lists` | test-helpers, lists, categories, editors | 219 s |
| animations | `workflows-and-editing` | workflows, record-editor, budgets, accounts | 222 s |
| animations | `shell-dashboard-and-data` | shell, dashboard, data, charts, statements, statement-rules | 220 s |

Two workers run a core group's tests in roughly 0.45 of that time, so each job should take about 5
minutes with its setup. `editing-and-lists` and `workflows-and-previews` also install WebKit, because
tests in them launch it.

Rebalance when a group's job runs clearly longer than the others: the per-file run times are in each job's
log, and a local run with `--reporter=json` gives them too.

A failure that only CI shows is reproduced on Linux in Docker, with the official
`mcr.microsoft.com/playwright:v<version>-noble` image matching the installed `@playwright/test`. Use a
throwaway worktree, so the host's `node_modules` stays out of the container, and install Bun with
`npm i -g bun` (the image has no `unzip`).

## What to run

Build the app once and test against the production bundle, as CI does. The plain run uses 6 workers on the
user's Mac (8 cores); a `@motion` run always uses 1:

```sh
bun run build                                                        # once, and again after any app change
PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/<file> --project=desktop --project=mobile --workers=6
PLAYWRIGHT_SERVER=production PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- tests/features/<file> --workers=1
```

The production server serves whatever `.next` holds, so it refuses to start when an app file is newer
than the bundle and asks for `bun run build`: a stale bundle once failed a test on a fault already fixed.

Production runs start their own server on this checkout's production port and stop it afterwards. A
local dev run (drop `PLAYWRIGHT_SERVER`) uses the checkout's dev port: `tests/support/servers.ts` derives
a block of four ports from the checkout's path, so parallel worktrees never test each other's code, and it
is the only place ports are chosen. `bun run test:servers` keeps the dev server warm between runs. Dev
servers send an `x-finpoint-checkout` header, and a run refuses any server on its port that names another
checkout or none. Set `FINPOINT_TEST_PORT=<port>` to move this checkout to that port and the next three
when its derived block clashes. `npm run dev` keeps port 5173 for Google OAuth; the suite never uses it, or
5174, 5273 or 5274.

- `bun run test:e2e` runs the plain tests with one worker; all Playwright arguments pass through: file
  paths, `--grep`, `--project`, `--workers`, `--headed`. `PLAYWRIGHT_WORKERS` (a number or a percentage
  such as `50%`) sets the same worker count.
- Domain: `bun test tests/logic/<module>.test.ts`, or `bun test` for everything.
- Structure: `bun run check:tests`, and `bun test tests/tools` after changing the checker or prove-red.
- `bun run types:e2e` checks the browser tests, their helpers and the Playwright configuration;
  `bun lint:check` is the read-only Biome check.

Playwright records failure screenshots and retains failure traces under `test-results/adhoc`, and writes
the HTML report to `playwright-report/adhoc`; both directories are ignored. Open the report with
`bunx playwright show-report playwright-report/adhoc`, or download a CI report artifact and open its
folder the same way. Open a trace with `bunx playwright show-trace test-results/adhoc/<case>/trace.zip`.

OAuth on the test ports is not supported and not needed: the suite runs signed out, and financial data
never touches the auth broker.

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
  `tests/equivalence/base.ts` holds the base build, the servers and the locks, which
  `bun run bench` (see `docs/agents/verify/README.md`) shares.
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
  fails unless the base shows the old or the new copy and the head the new, reads exactly those
  role-and-name pairs as one in the ARIA comparison, and paints over only their regions (whose box
  and text must still match across both apps). A base that already shows the new copy (one built
  after the change) leaves that change a no-op: the case compares normally, with no paint. Everything else in the case compares exactly, so an
  unrelated heading in the same dialog is still a difference, and a head copy other than the
  approved one is a failed case.
- `--workers <n>` (default 6), `--grep <text>` (a case-id filter) and `--timeout <ms>` (the
  per-case limit, default 180000) pass to Playwright.

What the harness cannot see is listed in `tests/equivalence/README.md`.

Base captures are written fresh on every run and never committed: screenshots differ between
operating systems and fonts, so both sides must come from the same machine in the same run.
