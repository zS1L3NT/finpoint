# Commit Guide

Rules for every commit, branch, and pull request an AI agent makes in this repository.

## Explicitness

Branches and pull requests change what the user has to review, so act on them only when the user says so explicitly, or after you ask directly and get an explicit yes. A request to commit, push, prepare, or run CI is not a request for a new branch or pull request. When unsure, ask.

Pull requests are the costlier mistake: a PR number is permanent and cannot be taken back. A wrong branch is cheap to fix, until a pull request is opened from it.

## Commits

- **Signed only.** Commit with `git commit -S` using the GPG key. Before the first commit, confirm `git config gpg.format` is unset or `openpgp` and `git config user.signingkey` names a key listed by `gpg --list-secret-keys`. With no GPG key, or if signing fails, leave the changes uncommitted and tell the user. Never pass `--no-gpg-sign` or disable `commit.gpgsign`.
- **Your lines only.** Other agents edit this working tree in parallel, so stage only the lines this thread changed. Stage whole files only when every change in them is yours; for mixed files, stage just your hunks with `git apply --cached <patch>`. Confirm `git diff --cached` before committing. Never use `git add -A`, `git add .`, or `git commit -a`.
- **Format:** plain Conventional Commits (`type(scope): subject` or `type: subject`), lowercase after the colon.

## Branches

- **Descriptive `t3/` name.** Name branches `t3/<short-kebab-description>` after the feature or fix. Never leave a branch named after an issue number (such as `t3/issue-63`): rename the part after `t3/` once you load the issue into context, before pushing or opening a PR.
- **Rename, never fork.** When renaming a branch, rename it in place with `git branch -m t3/<short-kebab-description>` before the first push or PR so no extra branch is left behind.
- **Stay on the thread's branch.** Follow-up work in a thread is committed to that thread's branch, including work handed to delegates. Branch off it only when the user explicitly asks. A new branch starts from `main`.

## Pull Requests

- **Explicit only.** Open, close, retarget, or stack a PR only when the user explicitly asks or confirms.
- **Target `main`** unless the user explicitly approves a stacked PR. Open it from the `t3/` branch.
- **Assignee:** assign every PR to `zS1L3NT` (`gh pr create --assignee zS1L3NT`).
- **Find the PR before you branch.** When work is tied to a PR the operator already opened, find it by the head commit (`gh pr list --state open --search <HEAD sha>`), not only by the current branch name, and push only to its head branch. Never open another PR for it.
- **Title:** `type(scope): subject` (naming a real symbol when one carries the change).
- **Body:** use this template, not the one in the `/pr` skill. It is adapted from pstack's [Opening a PR](https://github.com/backnotprop/pstack/blob/4a4f41c46c67a006658ac17cef2d092593f6b26a/skills/poteto-mode/playbooks/opening-a-pr.md) playbook; where they differ, this file wins. Write a one-minute briefing under 40 lines of prose, with these `##` headings in order, dropping empty ones:
  - `## Why`
  - `## What changed`
  - `## Scope`
  - `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about)
  - `## Blast Radius` (include `**Door:** one-way | two-way`)
  - `## Verification` (each claim backed by evidence or a label: measured, inferred, or guess)
- **Approval** belongs to humans. Leave reviews as comments; never approve a PR.
- **CI after every push.** GitHub skips the `ci` workflow on PRs that conflict with `main`. After each push, run `gh pr view <n> --json mergeable` and `gh run list --branch <branch>`, and call the PR green only when the `ci` run for the head SHA passed.

### PR Labels

- **Keep PRs light.** Apply only matching `risk:*` labels (`risk: breaking`, `risk: data-migration`, `risk: security`), plus `kind: motion` or `kind: ui-ux` when PR evidence applies.
- **Keep issue-only labels off PRs.** Never put `needs:*`, `agent-ready`, or `area:*` on PRs.

### PR Evidence

- **UI changes** need before and after screenshots; **motion or timing changes** also need before and after clips (≤10s MP4). New UI needs only the after.
- **Match both sides.** Capture before and after at the same route, data, theme, viewport, scroll position and crop, so the change is the only difference.
- **Keep the PR body clean.** Put screenshots, videos, and long verification logs in a **PR comment** and link that comment from `## Verification`.
- **Upload to GitHub, never commit.** Open the PR first, upload via the `pr-evidence` skill (`https://github.com/user-attachments/assets/…`), and keep evidence out of the repository.
- **Make the change obvious.** Crop tightly to the changed region (or annotate/highlight the exact element) with a one-line caption stating what moved or changed. Use the dark theme by default; add light only when the change depends on the theme.
- **Check every screen it changes:** when a shared component or field changes, inspect every screen that renders it, and include evidence only for screens where it looks or behaves differently.

## Issues & Labels

- **Keep layers separate.** Native GitHub Issue Types (`Bug`, `Feature`, `Task`), Projects fields (`Status`, `Priority`, `Size`), and native Sub-issues/Blocked-by replace redundant labels.
- **Respect readiness gates (`needs:*` vs `agent-ready`).** Stop and resolve `needs:*` with the user before writing code; never leave both `needs:*` and `agent-ready` on the same issue.
- **Use the repo's existing labels** (`gh label list`): 1–3 per issue, 4 max with `risk:*`.
