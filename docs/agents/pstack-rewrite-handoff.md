# pstack rewrite: handoff

Read this first if you are a new thread continuing the Finpoint rewrite (PR #100). The run was paused on 2026-12-12 at the operator's request: it had used one Claude account's whole weekly limit and part of a second account's.

**Delete this file before PR #100 leaves draft.**

## 1. Where everything is

| What | Where |
| --- | --- |
| Pull request | #100, draft, `ai/refactor` → `main`. Never open another PR. Never rename this branch. |
| History | 47 signed commits on top of `main@6418555a` (rebased 2026-12-16 19:30 to take PR #103, the ePOSB Kids DBS import: its code carried into the L03 parser table untouched, and its test moved into `tests/logic/importer.test.ts` by a `phase 3 · main` commit; the pre-rebase head is the local tag `backup/ai-refactor-pre-main-103`). When `main` moves again, rebase the same way (no merge commits) and port any test written in the retired `tests/domain/` layout. Commits are one per ticket or unit, labelled `phase N · Tnn`, `· I25` or `phase 3 · <unit>`, plus seven `phase 2 · CI` fixes and one `phase 3 · equivalence` fix (approved copy holds against a base that already shows it). They are in integration order, so T12 (phase 1) comes after some phase 2 commits: reordering conflicts. The 133 original commits are behind the local tag `backup/ai-refactor-pre-regroup` (head `f983f7ff`). The final tree is identical. |
| Plan, tickets, reviews, trail | `/Users/mac/Projects/finpoint/.scratch/pstack-rewrite/` (gitignored, Mac only). Start with `plan.md`, then the `issues/` ticket you pick up. `decisions.tsv` is the decision trail and `agents.tsv` is the agent log. Old SHAs in these files refer to the pre-regroup history, which the backup tag keeps reachable. |
| Decision register | `docs/decisions.md`. Each line ends `*<status>; <guard>.*` |
| Test suite guide | `tests/README.md` (layout, guards, prove-red, proof naming, CI groups) |
| Target architecture for phase 3 | `.scratch/pstack-rewrite/research/architecture-v2.md` (units and waves) |

## 2. Rules the operator set

- **PR and branch.** Stay on `ai/refactor` and PR #100. Children never push and never touch PRs. Keep the PR a draft until everything is done, then mark it ready.
- **Committing.**
  - Signed commits only (`git commit -S`). Never pass `--no-gpg-sign`.
  - Stage only your own files. Never `git add -A`, `.` or `-a`.
  - Never commit `next-env.d.ts`. No bare `git stash`.
- **Tests.**
  - Never bind ports 5173, 5174, 5273 or 5274 in tests.
  - Rewrite every test. No tautological or coverage-chasing tests: each guard must be proven red.
  - Phase 2 pins current behaviour. App code changes only in T22 restorations and in later phases.
- **Accepted design.** Left-aligned Records filters are accepted.
- **Graphify.** It is per worktree and never committed (done in T01).
- **Out of scope.** Changes to `~/Tools/skills` are a written plan only.
- **Models (operator, 2026-12-12).**
  - **Bigger tasks** (design, logic refactors, sync, test suites, lint encoding): Sonnet 5.5 `high` writes the code, Opus 5.5 `medium` is the first reviewer (did it complete the task?), and Sol (`gpt-6.1-sol`) `medium` is the second reviewer (general review).
  - **Smaller tasks** (mechanical runs, proofs, small edits, docs touch-ups): drop each one level. Sonnet `medium` writes, Opus `low` reviews, Sol `low` reviews.
- **Usage, the binding constraint.**
  - The run paused once after using one Claude account's whole weekly limit and part of a second account's.
  - The cost came from writers looping through 3 to 4 Sol rounds per ticket, each round re-proving many sabotages, plus a long-context orchestrator.
  - At most 2 Claude children at once.
  - At most 2 review rounds per ticket. After that, the orchestrator fixes what is left or records it as a known gap.
  - Pace each 5-hour window so the work lasts to its end. Stop at a clean point, not mid-ticket.
  - Leave padding (operator, 2026-12-15). Stop starting new delegates at about 80% of a window, because children keep using quota. Schedule the next window about an hour after the limit resets, not the moment it does.
- **Machines (operator, 2026-12-12).** Work purely on zS1L3NT-Mac: all writing, reviews, commits and single-core runs. Delegate only test runs to zS1L3NT-Windows (T3 environment `883bfa2b`), and only when they need its compute, such as multi-core suites. Those runs go in Windows' own worktree, which resets to `origin/ai/refactor` first. Windows never commits.

## 3. Status by phase

| Phase | State |
| --- | --- |
| 0. Ground: research, register, architecture, audits | Done. T01–T10. |
| 1. Pin: per-checkout test isolation, equivalence harness | Done. T11, T13a, T12. |
| 2. New behaviour suite | Done, 2026-12-15. T13–T19 and T21–T24 and Issue 25 are on `ai/refactor`. The old suite and the harness are gone. |
| 3. Refactor by slices | Started 2026-12-15. Wave 1 (R01) is on `ai/refactor` (`issues/R01-subtraction.md`). Wave 2 is done (L03, U02, U01, U03, F01, L01, L05). L05 kept the post-push re-arm in `auto-sync.ts`: Sol found the case it exists for (another tab pauses and resumes during an upload), now pinned by a domain test. Wave 3 is done: P02, F02 and P01 (F02: Records are written from a typed `RecordDraft`; the test adapter `tests/support/record-writes.ts` keeps the "left out, keep the current choice" rule by reading `getRecord`. P01: the Data page runs its operations from one table through `perform(op)`; `armed` and `confirmingPush` stay separate because opening Overwrite Drive must not disarm an armed Clear, Demo or Pull; `drive-sync.ts` re-exports no data symbol and owns `takePendingDriveRedirect`, `isAuthRedirect` and `driveVaultProven`). Wave 4 is done, so Phase 3 is complete (2026-12-17). U04: (the Record creator and editor share their field blocks through TanStack's `withFieldGroup` in `src/components/dialogs/record-form-fields.tsx`; both dialogs call `useAppForm`; each dialog's notes, suggestions and Allocation card controls are props; D7's two uncovered cases, two saves without remount and an edit during a save, were checked by an uncommitted spec at base and head). U05: each list's URL params are named once in a `FilterSpec` (`src/logic/filter-params.ts`: `parseFilters`, `clearParams`, `countFilters`, `rawParams`, `presentParams`), and every old active-count quirk is a visible spec line; `tests/logic/filter-params.base.json` holds the specs to the old rules for 1,836 URLs (regenerate with `bun tests/support/filter-params-baseline.ts --rev ac15a40c`). Local follow-up: `tests/features/workflows.e2e.ts:447` fails 3 of 5 on the Mac's mobile-motion project at U04's base as well (Expected < 389, Received 399); CI passes it. Follow-up for whichever unit owns `src/components/charts/cashflow-chart.tsx`: it imports `typeof getPaceView` only for a prop type, so export a named pace type and make `getPaceView` private (review-L01-sol nit). Each unit's ticket is `issues/<unit>-*.md`, and the shared rules are in `issues/P3-rules.md`. |
| 4. Encode lessons: lint rules, docs, verify skill, skills plan | **Done (17 Dec 2026).** Plan: `issues/phase-4-plan.md`. **Window A done (17 Dec 2026):** one Biome GritQL plugin per lint-guarded decision in `lint/` (D-005, D-013, D-025, D-039, D-061, D-100, D-101), each proven red on a fixture lifted from the commit of its real past mistake plus written cases for common spellings (`tests/tools/lint-rules.test.ts`, `tests/proofs/D-xxx-lint-off.diff`); `bun run guards` now fails when a *lint rule* decision has no plugin wired in `biome.json`'s plugin arrays; D-025, D-100 and D-101 now *hold*; `SelectField` groups control and hint in one `gap-1` wrapper instead of `-mt-1`; four other negative margins carry a `biome-ignore` with a reason; CONTEXT.md says Incomplete Record. **Window B done (17 Dec 2026):** docs checked against the code (AGENTS.md, STYLE.md, COMMIT.md, README.md, tests/README.md, docs/agents); a rule → enforcer table at the end of STYLE.md (38 rows, 10 review-only, listed in the 4B ticket's Result as candidates); the `.claude/skills/verify-finpoint/` skill with a feature map, recipes and a read-only `doctor.sh`, proven by one live run; the `~/Tools/skills` plan at `research/tools-skills-plan.md` (written only). Open gap: the Record creator and editor call `setApiErrors` themselves instead of `failSave`. |
| 5. Device runs, equivalence against `main`, PR body, mark ready | In progress. Plan: `issues/phase-5-plan.md`. The final Sol interrogation (`research/review-final-sol.md`) said NOT READY: M1 (no layer or mechanical STYLE enforcement) is closed by **P5-01** (18 Dec 2026: `noRestrictedImports` layer rule, `check:tests` `pages`, `lint/routes.grit`, `lint/double-cast.grit`, `useImportType`, `useFilenamingConvention`, 22 proofs red); M2's docs contradictions are fixed, except its `tests/support/motion.ts` bullet, which was wrong (the file exists and is used). Runs: Mac `@motion` 114 passed and 4 failed under load, those 4 passed 12/12 alone; Windows (`8ff9e4d4`) `bun test` 508 pass, 1 POSIX-only skip, after the `phase 5 · Windows` fix; Windows plain suite 561 passed, its 8 failures (load timeouts, WebKit not installed) all pass alone; full equivalence against `main@6418555a` on `8ff9e4d4`: 570 cases, 112 differ, 0 unexplained, exit 0 with `research/equivalence-allow.json` (each entry names its decision and commit; the Category filter's shadow blur, max 9/255, is accepted as a side effect of T22's fixed popup and flagged in the PR body). **Next: hand back** (`issues/phase-5-plan.md` window 2): screenshots per visible change via `pr-evidence`, the PR body from `.scratch/pstack-rewrite/pr-body.md`, delete this file, confirm CI, then ask the operator before `gh pr ready 100`. CI flaked once each on 3 pushes (budgets:120, test-helpers:97 (fixed), editors:410), each green on rerun. Marking the PR ready needs the operator's OK. |

**CI:** runs only the new suite. Check the latest run on PR #100.

**Known flake:** the Dashboard test "Monthly budgets card: a second click clears the selection, and editing the selected budget keeps it selected" fails about 1 in 5 locally under load: 4/24 on U02, and 5/24 on its base. Its failing assertion is a one-shot URL read, so it should poll. Fix the test's wait in the Dashboard slice.

**Stale bundles:** `PLAYWRIGHT_SERVER=production` serves whatever `.next` holds. On 2026-12-16 a chart-intro "fault" that failed every local run was a bundle built before the stale-dim fix (research/chart-redim.md). The test server now refuses a bundle older than any app file; run `bun run build` after every rebase or app change. Local production results from 2026-12-16 before 07:40 in the `ai/refactor` worktree ran on that old bundle; CI, which always builds, was green on each landed head.

**Dev-server-only failures:** on dev servers (the local default), D-088 "a Budget opens from the list without another route request…" fails 6/6 and "Statement search sheet: shows nothing while its query is held" fails 3/3 on mobile, on U03 and on its base alike (2026-12-16). Both pass against production bundles (`PLAYWRIGHT_SERVER=production`, as CI runs). Verify these two with production bundles.

**Known flake:** the Workflows test "the tabs move between views by keyboard…" fails about once per full local run on desktop (a one-shot `toHaveURL`), on U01, U03 and their base; it passes in isolation.

**Known flake:** BB-180 "grows without shrinking back" failed once in 32 local repeats on 2026-12-15, after the intro-stall fix. Its message now prints every frame as `extent@opacity`. Read it from the next failure before changing anything.

**Known proof gap:** D-085's "never comes back" half has no mobile-motion proof. On a phone, Back clears the earlier import before the pick, so no sabotage can turn it red there (`research/d085-return.md`).

## 4. Unfinished branches

None. I25, T24, T22 and T21 landed on 2026-12-15, with four `phase 2 · CI` fixes: WebKit in CI, the legend colour on Linux, the D-085 sampler start (`research/d085-return.md`), BB-180 intro recordings that skip the intro's middle, and `check:tests` requiring every proof to apply to today's code. Each ticket's Result section records what was found at integration.

## 5. Next tickets, in order

1. **Phase 3**, by the waves in `architecture-v2.md`:
   - Wave 1: R01. Done.
   - Wave 2: F01, L01, L03, L05, U01, U02, U03. Done.
   - Wave 3: F02, P01, P02. Done.
   - Wave 4: U04, U05. Done.
   - Each unit must end green on lint, types, `bun test`, its route's browser files and its equivalence routes.
   - Known app faults, held as fixme guards, to fix in their slices:
     - The Drive overwrite confirmation opens without a trigger, so Cancel and Escape leave focus on `<body>` (BB-002, `data.e2e.ts`).
     - T21 Result: "Statement search sheet: shows nothing while its query is held" once timed out after 45 s in a full run, and passed 10/10 alone. Watch it.
2. **Phase 4.**
   - Done. Window A: the `/correct` lint pass and the Incomplete Record rename. Window B: the docs rewrite, the rule → enforcer table, the `verify-finpoint` skill and the written `~/Tools/skills` plan.
3. **Phase 5** (`issues/phase-5-plan.md`).
   - Mac and Windows full runs, and a final whole-PR Sol interrogation against plan.md's done predicate.
   - Equivalence against `main@6418555a` (the rebased base; `7e14ef79` before PR #103), with zero unexplained differences.
   - The PR body via the `pr` skill (Closes #90, #97, #101).
   - Delete this file, then ask the operator before marking PR #100 ready.

## 6. Decisions taken

The operator said to do what is best without reviewing each task (2026-12-12). These are the orchestrator's calls. Each one is recorded in `decisions.tsv`.

- **Phase 3 scope:** the full plan, every unit in `architecture-v2.md`.
- **Overview rounding:** the month-end metric is the figure of record. The Overview line must end on it, so round once at the end, not per point. This is a small Phase 3 task with a guard proven red, and it is listed as an explained difference in the equivalence run.
- **D-042:** keep it to Records, as the evidence says. Reword the decision to say Records only. Statements stay as they are.
- **D-068:** reword the decision to the approved design, the toggle on the label's line. Do not move the toggle.
- **The Dashboard dimming on a month change:** diagnose it as a small task in Phase 3, next to the Dashboard slice. Fix it only if it is an app fault a person would see.
- **Possible bug, not confirmed:** one frame once showed the forecast nearly drawn just before its intro. Check it during that diagnosis.

## 7. How to

- **Prove a guard red.** Commit first: prove-red builds from HEAD.

  ```
  PLAYWRIGHT_SERVER=production [PLAYWRIGHT_ANIMATIONS=1] bun run prove-red -- --patch tests/proofs/<name>.diff -- <file> --grep "<title that selects only that test>" --project=desktop --project=mobile --workers=2
  ```

  Motion tests use `--project=desktop-motion --project=mobile-motion --workers=1`. If more tests than the target are selected, the result is NOT PROVEN.
- **Production bundles** for local browser runs: `bun run build`. A worktree needs its own `bun install`, because Turbopack refuses a symlinked `node_modules`.
- **Delegating in T3.**
  - Claude: `providerInstanceId: claudeAgent`, `model: claude-opus-5-5`, `options.effort`.
  - Sol: `providerInstanceId: codex_school`, `model: gpt-6.1-sol`, `options.reasoningEffort: medium`.
  - Code units use `isolation: worktree`.
  - A Mac Claude kickoff starts: "Read /Users/mac/.agents/skills/poteto-mode/worker.md before anything else. Then read /Users/mac/.agents/skills/poteto-mode/SKILL.md."
- **A CI-only failure.** Reproduce it on Linux in Docker, with `mcr.microsoft.com/playwright:v<version>-noble`.
  - Use a throwaway worktree, so the Mac's `node_modules` stays out of the container.
  - Install Bun with `npm i -g bun`, because the image has no `unzip`.
  - That is how the T24 legend-colour failure was found.
- **The trail.** Run `~/.agents/skills/show-me-your-work/scripts/log.sh decisions.tsv <phase> <decision> <why> <evidence> <result>` from inside the plan folder. The path is relative.

## 8. How a ticket lands on `ai/refactor`

Keep the history flat and shaped like the 14 commits already there. Every ticket from T22 onwards lands the same way.

1. **The writer works on its own local branch**, named `ai/phase-<N>-<ticket>-<slug>`, in its own worktree. It commits there in as many signed commits as it likes. It never pushes and never merges.
2. **Reviews run on that branch:** Opus for completion, then Sol, at most 2 rounds. Fixes are more commits on the same branch.
3. **When the ticket is done, it becomes one commit.** Squash the branch into a single signed commit:
   - Title: `<gitmoji>🤖 phase <N> · T<nn>: <what it does>`, for example `✅🤖 phase 2 · T24: …`.
   - Body: `Squashed from <n> commits`, then one `- <sha> <subject>` line per original commit.
   - A small follow-up that belongs to an already-landed ticket gets its own commit labelled with that ticket, like the D-010 commit. A CI fix that belongs to no ticket is labelled `phase <N> · CI`.
4. **Put it on `ai/refactor` and keep the handoff on top.** This handoff commit stays the last commit until Phase 5 deletes it:
   1. `git rebase --onto ai/refactor~1 ai/refactor <branch>`. This moves the ticket below the handoff.
   2. Squash it, with `git reset --soft ai/refactor~1` and then `git commit -S`.
   3. Cherry-pick the handoff commit back on top with `-S`. Update its status lines (§3, §4, §5) in the same step, with `--amend`.
   4. Point `ai/refactor` at the result, run the checks in §5, and push with `--force-with-lease=ai/refactor:<old head>`. Never use a plain `--force`.
   5. Delete the ticket's branch and its worktree.
5. **Never use merge commits. Never push a ticket's branch.** Never open another PR.
6. **Restack the other open branches** onto the new tip, with `git rebase --onto <new tip> <old tip> <branch>`, so every open branch always sits on the current handoff commit.

## 9. Loose ends

- **History was rewritten on 2026-12-12.** Any older checkout of `ai/refactor` must run `git fetch && git reset --hard origin/ai/refactor` before use.
  - That includes the Windows runner's checkout.
  - It also includes the equivalence cache worktree at `~/.cache/finpoint-equivalence/f983f7ff…`, which the harness can rebuild.
  - The old SHAs live only in the Mac's local tag `backup/ai-refactor-pre-regroup`. The tag is not pushed.
- **Windows (`zS1L3NT-Windows`, environment `883bfa2b`) has not run the suite since 2026-12-10, at the T11 stage.** The runner thread is "PR 100 Windows test runner" and has finished. It never commits.
  - Phase 5 needs a fresh full multi-core run there.
- **Plan folder:** the copy in the `ai/refactor` worktree (`.scratch/pstack-rewrite`) is a mirror. Write only to the one in `/Users/mac/Projects/finpoint/.scratch/pstack-rewrite/`.
- **Remote branches** `ai/finpoint-learning-guide` and `ai/record-files` are not part of this work. Leave them alone.
- **For the operator:** the old Codex cask at `/opt/homebrew/Caskroom/codex/0.175.0` can be removed once T3 has restarted on 0.177.1.
- **Orchestrator thread of the first run:** "Pstack-Driven Full Codebase Rewrite" (T3 thread `44fb0fea`). Its child threads are all finished or cancelled.
