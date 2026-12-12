# pstack rewrite: handoff

Read this first if you are a new thread continuing the Finpoint rewrite (PR #100). The run was paused on 2026-12-12 at the operator's request: it had used one Claude account's whole weekly limit and part of a second account's.

**Delete this file before PR #100 leaves draft.**

## 1. Where everything is

| What | Where |
| --- | --- |
| Pull request | #100, draft, `ai/refactor` → `main`. Never open another PR. Never rename this branch. |
| History | 14 signed commits, one per ticket, labelled `phase N · Tnn`. They are in integration order, so T12 (phase 1) comes after some phase 2 commits: reordering conflicts. The 133 original commits are behind the local tag `backup/ai-refactor-pre-regroup` (head `f983f7ff`). The final tree is identical. |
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
- **Machines (operator, 2026-12-12).** Work purely on zS1L3NT-Mac: all writing, reviews, commits and single-core runs. Delegate only test runs to zS1L3NT-Windows (T3 environment `883bfa2b`), and only when they need its compute, such as multi-core suites. Those runs go in Windows' own worktree, which resets to `origin/ai/refactor` first. Windows never commits.

## 3. Status by phase

| Phase | State |
| --- | --- |
| 0. Ground: research, register, architecture, audits | Done. T01–T10. |
| 1. Pin: per-checkout test isolation, equivalence harness | Done. T11, T13a, T12. |
| 2. New behaviour suite | About 85%. T13–T19 and T23 are on `ai/refactor`. T24, T22 and Issue 25 are on side branches (section 4). T21 has not started. |
| 3. Refactor by slices | Not started. |
| 4. Encode lessons: lint rules, docs, verify skill, skills plan | Not started. |
| 5. Device runs, equivalence against `main`, PR body, mark ready | Not started. |

**CI** at the head is red, on two failures that only appear in CI. Issue 25 fixes both (section 4).

## 4. Unfinished branches, all stacked on `ai/refactor`

Each branch sits on top of this handoff commit. Integrate them in the order below.

### `ai/phase-2-i25-ci-failures`: the two CI-only failures

Ticket: `issues/25-ci-failures-f983f7ff.md`. The agent committed fixes and proofs, then hit the rate limit before reporting.

- **Replace pending queue drops `page=2` on a candidate search.**
  - Cause: framer-motion 12's AnimatePresence. An exit that ends mid-transition re-applies stale children, with their old handlers.
  - Fix: a backport of framer-motion 15's fix as `patches/framer-motion@12.38.0.patch`. prove-red now reinstalls dependencies when a proof changes `package.json`, `bun.lock` or `patches/`.
- **Escape does not close a Record preview opened inside a sheet.**
  - Cause: Base UI moves focus into the dialog one frame late, so the sheet took the Escape.
  - Fix: in `src/components/ui/dialog.tsx`.
- Proofs: `behaviour-stale-presence-children.diff` and `behaviour-escape-before-preview-focus.diff`. The commit message says both were proven red.
- **Left to do:**
  1. Run `workflows.e2e.ts` and `budgets.e2e.ts` on desktop and mobile, plus `bun test`, lint, types and `check:tests`.
  2. Ask Sol for one review.
  3. Write the Result section into ticket 25.
  4. Integrate first, so CI goes green.

### `ai/phase-2-t24-shared-test-tooling`: one shared Locator sampler, chart pixel reading, parked behaviours

Ticket: `issues/24-shared-test-tooling.md`, which holds the rounds 1–3 Results. Sol reviews are in `research/t24-review*.md`.

- **Already in the branch.**
  - The merge onto `ai/refactor`, including the `workflows.ts` conflict, resolved to T24's folded sampler.
  - A port of T17's Budget and Dashboard tests to the Locator samplers.
  - The orchestrator's fix for Sol's round 3: chart ink is read against its painted opacity, intro recordings that stall are retried, and Allocation card growth is measured from its own remove button.
- **Proven at the tip:**
  - `BB-206-moves` is PROVEN RED 2/2.
  - The two changed tests pass 16/16 on the motion projects.
- **Left to do:**
  1. Prove red on the motion projects, with `--workers=1` and the narrow grep: `BB-206-margin`, `BB-206-no-growth`, `BB-180-no-intro`, `BB-180-reset`, `BB-180-hover-gap`, `BB-180-right-hover`, `BB-180-hover` and `BB-180-resize`.
     - `BB-180-no-intro` matters most, because the opacity change could weaken it.
     - `reset` and `hover-gap` are Sol's candidates and have never run.
  2. Check that the controls `BB-206-control` and `BB-180-control` stay green.
  3. Run the full checks.
  4. Integrate. **No more Sol rounds**: this ticket has had four.

### `ai/phase-2-t22-restorations`: restore regressed decisions and fix the sync races

Ticket: `issues/22-restorations.md`. Sol reviews are in `research/t22-review*.md`.

- **Done through round 2:**
  - Pause at the transfer boundary.
  - The Selection Bar tap on WebKit, and its exit no longer blocking clicks.
  - Engine lifetime (`startAutoSync()` returns `stop`).
  - Equivalence accepts either copy.
  - A paused flush keeps its pending work.
  - D-062 placeholders, D-080 44px targets, the D-068 phone layout, named clear buttons, the Category filter no longer scrolling, and the copy for D-025, D-100 and D-101.
- **Round 3, not finished.** The last two commits are unverified work for Sol's two remaining findings in `research/t22-review-r2.md`. `🐛🤖 make stop wait for the background cycle a Resume started…` covers finding 2, and the `🚧🤖 wip:` tip covers finding 1:
  1. The D-025 equivalence allowance must excuse only the exact approved copy, not the whole case. Sol's unrelated-heading mutation must fail.
  2. `stop()` must wait for a background cycle that Resume started, and refuse new ones while it drains. The proof is `auto-sync-stop-resume.diff`.
- **Left to do:** finish and verify the WIP, prove both red, and run `auto-sync.test.ts` at `--rerun-each 20`. Then integrate, with no more Sol rounds.

## 5. Next tickets, in order

1. **Integrate I25, then T24, then T22.** For each:
   - Land it as one commit, the way §8 describes.
   - Run `bun lint:check`, `bun types:check`, `bun run types:e2e`, `bun run check:tests --pending` and `bun test`.
   - Push, then check the CI run.
2. **T21.**
   - Delete the old suite (`tests/core`, `tests/animations`, the old `tests/domain` files, including `drive-baseline.test.ts`), and the string-form samplers in `tests/support/motion.ts`.
   - Drop `--pending` from `check:tests`.
   - Rebalance the CI groups in `.github/workflows/ci.yml`.
   - Switch the Dashboard sparkline test (BB-225) to `paintedGrowth`.
   - Make `check:tests` refuse `getElementsByTagName` and `document.links` in the new suite. This means rewriting the T14 and T16 tests that use them.
   - BB-220 is still PARTIAL: neither the Records sheet nor the future Records sheet is sampled yet.
   - In `docs/decisions.md`, flip the roughly 30 lines that still say "to be confirmed by its guard" to *holds* where their guard passes.
   - Prove inventory coverage against `research/behaviors-*.tsv`.
3. **Phase 3**, by the waves in `architecture-v2.md`:
   - Wave 1: R01.
   - Wave 2: F01, L01, L03, L05, U01, U02, U03.
   - Wave 3: F02, P01, P02.
   - Wave 4: U04, U05.
   - Each unit must end green on lint, types, `bun test`, its route's browser files and its equivalence routes.
4. **Phase 4.**
   - The `/correct` lint pass: rules for D-005, D-013, D-025, D-039, D-061, D-100 and D-101, each proven on a real past mistake. D-025, D-100 and D-101 stay *broken, to restore; lint rule* until then.
   - Rename Pending Record to Incomplete Record in `CONTEXT.md`.
   - The docs rewrite.
   - The `verify-finpoint` skill.
   - The written `~/Tools/skills` plan.
5. **Phase 5.**
   - Mac and Windows full runs.
   - Equivalence against `main@7e14ef79`, with zero unexplained differences.
   - The PR body via the `pr` skill (Closes #90, #97, #101).
   - Delete this file, then mark PR #100 ready.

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
- **Production bundles** for local browser runs: `bun run build && bunx vite build --config tests/harness/vite.config.ts`. A worktree needs its own `bun install`, because Turbopack refuses a symlinked `node_modules`.
- **Delegating in T3.**
  - Claude: `providerInstanceId: claudeAgent`, `model: claude-opus-5-5`, `options.effort`.
  - Sol: `providerInstanceId: codex_school`, `model: gpt-6.1-sol`, `options.reasoningEffort: medium`.
  - Code units use `isolation: worktree`.
  - A Mac Claude kickoff starts: "Read /Users/mac/.agents/skills/poteto-mode/worker.md before anything else. Then read /Users/mac/.agents/skills/poteto-mode/SKILL.md."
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
- **CI** on the latest push is expected to fail on the same two CI-only failures, until I25 lands.
- **Plan folder:** the copy in the `ai/refactor` worktree (`.scratch/pstack-rewrite`) is a mirror. Write only to the one in `/Users/mac/Projects/finpoint/.scratch/pstack-rewrite/`.
- **Remote branches** `ai/finpoint-learning-guide` and `ai/record-files` are not part of this work. Leave them alone.
- **For the operator:** the old Codex cask at `/opt/homebrew/Caskroom/codex/0.175.0` can be removed once T3 has restarted on 0.177.1.
- **Orchestrator thread of the first run:** "Pstack-Driven Full Codebase Rewrite" (T3 thread `44fb0fea`). Its child threads are all finished or cancelled.
