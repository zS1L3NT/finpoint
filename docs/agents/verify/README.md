# Verify Finpoint

Finpoint is a Next.js client app over IndexedDB. Users touch it in a browser, so verification drives the real app through the repo's Playwright suite (`tests/features/`) and Bun suite (`tests/logic/`). Do not invent a harness: pick the files from the [feature map](features/README.md) and run them. `tests/README.md` is the reference for the suite; this file is the order of work.

## Doctor

Run first, and again whenever a run behaves oddly. It is read-only.

```sh
docs/agents/verify/doctor.sh
```

It prints the checkout's own test ports, who listens on them and on the four reserved ones, whether `.next` is stale, and whether Chromium is installed. Fix what it flags before running tests.

## Rules that never bend

- **Ports.** Never bind or aim a run at 5173, 5174, 5273 or 5274. Test servers take the port block `tests/support/servers.ts` derives from this checkout's path, and `RESERVED_PORTS` refuses the four. Never point a run at another checkout's server. `npm run dev` (5173) is the operator's server, so leave it alone. For a manual look at a route, use `bun run test:servers`, which serves this checkout on its own dev port.
- **Production runs need a build.** `PLAYWRIGHT_SERVER=production` serves whatever `.next` holds and refuses to start when an app file is newer. Run `bun run build` after every change to `app/`, `src/`, `public/` or the config. Use production runs for anything you report: dev servers compile on first request and cause timeouts under load.
- **`@motion` tests run alone.** They sample animation frames, so they run one at a time: `PLAYWRIGHT_ANIMATIONS=1 ... --workers=1`. A plain run skips them.
- **A failing test is the code's fault until shown otherwise.** Keep the test as it was. Edit a test only where behaviour changed on purpose, and name each edited test in your report.
- **Flaky means measured.** Before calling a failure a flake, repeat it on the branch and on `main` (same command, `--repeat-each=5` or more) and report both counts, such as "branch 2 of 5, main 0 of 5". A failure that fails on the branch and passes on `main` is a regression.
- **Kill what you started.** Never kill by process name. Stop a server you launched by its own PID or Ctrl-C.

## Ladder

Climb as far as the change needs, in this order, and stop at the first red.

1. **Static.** `bun lint:check`, `bun types:check`, `bun run types:e2e`, `bun run check:tests`. CI runs exactly these in `checks`. `bun lint:check` prints `warn` rules (unused imports and variables) without failing, so read its warnings count.
2. **Domain.** `bun test tests/logic/<area>.test.ts` for the logic you touched (map: [features/README.md](features/README.md)), then `bun test` once before finishing (it also runs `tests/tools`, the self-tests of the checkers and lint plugins).
3. **Scoped browser, plain.** Build, then run only the feature files the map names, on both projects:
   ```sh
   bun run build
   PLAYWRIGHT_SERVER=production bun run test:e2e -- tests/features/<file>.e2e.ts --project=desktop --project=mobile --workers=6
   ```
   `--workers=6` suits the operator's 8-core Mac; CI uses 2. All Playwright arguments pass through (`--grep`, `--repeat-each`, `--headed`).
4. **Scoped browser, motion.** For every file you ran that holds `@motion` tests (the map says which), run them alone:
   ```sh
   PLAYWRIGHT_SERVER=production PLAYWRIGHT_ANIMATIONS=1 bun run test:e2e -- tests/features/<file>.e2e.ts --workers=1
   ```
5. **Prove red.** A new or changed guard is trusted only after it fails when the behaviour breaks. Select the guard with `-t` (bun) or `--grep` (Playwright) by its id, so the run is one test:
   ```sh
   bun run prove-red -- --patch tests/proofs/D-064.diff -- tests/logic/statements.test.ts -t "(D-064)"
   PLAYWRIGHT_SERVER=production bun run prove-red -- --patch tests/proofs/D-001.diff -- tests/features/lists.e2e.ts --grep "(D-001)" --project=desktop
   ```
   It prints `PROVEN RED` or `NOT PROVEN` with a reason per test. A fix commit also works as the patch: `--patch <sha>`. Write the sabotage patch against today's code (`git diff HEAD <old> -- <file>`); its hunks must not edit `tests/`. Store the patch in `tests/proofs/` and name it as `tests/README.md` says.
6. **Structure.** `bun run check:tests` again after any test, CI file or `docs/decisions.md` change; `bun run guards` runs its decision-guard check alone. A new browser file must join exactly one `core-group` (and one `animations-group` if it has `@motion` tests) in `.github/workflows/ci.yml`.
7. **Mutation, for `src/logic`, `src/core` and `src/mcp` changes.** `bun run mutation -- <module>` mutates `src/logic/<module>.ts`, `src/core/<module>.ts` for `core/<module>`, or `src/mcp/<module>.ts` for `mcp/<module>`, against its mapped tests and exits 1 below 75%. List each survivor you leave, with the reason.
8. **Equivalence, for a refactor.** `bun run equivalence -- --base <ref>` compares every route, first-click state and notification against `<ref>` (default `main`). Add `--grep "<case text>"` to narrow to cases, `--workers 4` on a busy machine, and `--allow <file>` for differences the change owes. Exit 0 means no unexplained difference; 1 means a difference; 2 means a case or the run failed. The report is `test-results/equivalence/report.md`. Case ids read `route accounts · populated · desktop-dark`, so `--grep "route accounts"` runs one route. Scoped tests assert little copy and layout, so a copy edit can pass steps 1 to 4 and still show here.
9. **Baselines, for a refactor that must keep old answers.** `bun tests/support/<name>-baseline.ts --check --rev <base sha>` regenerates the recording from the old sources in git and fails when the committed `tests/logic/*.base.json` differs.

Both `equivalence` and `bench` accept `--wait <minutes>` (default 60) for shared base locks; `--wait 0` refuses immediately when held.

## Bench

`bun run bench -- --base <ref>` measures lag on a large workspace: the dense scenario repeated 80 times (4,800 Records, 5,040 Statements), seeded into production builds of `<ref>` (default `main`, built and cached like the equivalence base) and of this checkout. It drives every route and the interactions in `scripts/bench-scenarios.ts` one at a time and prints a markdown table, base → head (change), also written with every sample to `test-results/bench/`. Run it with nothing else using the machine, and report it for any change that claims to make the app faster.

- `--cpu 4` throttles the CPU 4×, `--repeat 3` reports medians and the range across runs (base and head alternate order), `--scale 20` seeds fewer copies, `--bank-copies 100` adds that many Pending Statements, half with a Bank copy, and the Replace Pending interactions, `--only "<regex>"` selects rows by name, `--no-build` reuses this checkout's last build. Compare with `--repeat 3`: a single run always measures base first, cold.
- **Routes:** settle is the time from navigation start to the last commit, DOM change, request or long task, with 1.5 s of quiet after it. Long tasks, longest and TBT (each long task's time over 50 ms) cover the same span.
- **Interactions:** INP is input to next paint (the worst Event Timing duration, else the worst rAF-after-input; a scroll has no Event Timing entry, so it reads wheel to next frame). Settle, long tasks, TBT and dropped frames run from the first input (not from when Playwright starts looking for its target) until the page is quiet again, so work a click schedules for later counts. Dropped frames are whole frames missed by rAF gaps over 1.5 frames.
- **Commits** and **Components** count React commits and the components that rendered in them, read from `__REACT_DEVTOOLS_GLOBAL_HOOK__` because the Profiler is not in production builds.
- A row that cannot be driven reads `n/a` and is listed under "Not measured" (exit 2); a row still changing at the 300 s cap is listed under "Still changing".
- Noise on this Mac, base and head both `main`: medians of 3 runs agree within 5% on any settle or TBT above 100 ms, and single runs within about 10%. INP moves in steps of 8 ms, and a TBT under 100 ms by a few tens of milliseconds, so read those rows by their long-task counts. Commit counts agree exactly except for one in a few runs.

## Evidence

Put each of these in your report: the command, the pass and fail counts it printed, and the file it wrote.

- Plain and motion runs: the `N passed` line of the list reporter; failures leave `test-results/adhoc/<case>/` (screenshot, trace) and `playwright-report/adhoc/` (`bunx playwright show-report playwright-report/adhoc`).
- Prove-red: its `PROVEN RED` or `NOT PROVEN` lines.
- Mutation: its `module: NN.N% (X of Y mutants detected; bar 75%)` line; the JSON is `test-results/mutation/<module>.json`.
- Equivalence: the exit code and `test-results/equivalence/report.md`.
- A UI change also needs before and after screenshots under `## Evidence` in the PR body, and clips when a still cannot show the change (`COMMIT.md`, PR Evidence).

## Cleanup

- Playwright starts its server itself and stops it at the end; `prove-red` and `equivalence` remove their own worktrees and stop their servers.
- `bun run test:servers` keeps running until Ctrl-C. Stop it when you are done.
- The equivalence base build stays in `~/.cache/finpoint-equivalence/<sha>` on purpose. Delete it with `git worktree remove` only to force a rebuild.
- `test-results/` and `playwright-report/` hold the evidence; they are gitignored. Never remove them before you have reported.
- Revert scratch edits (`git status`) and leave `next-env.d.ts` out of every commit.
