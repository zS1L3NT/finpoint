# Commit Guide

Rules for every commit, branch, and pull request an AI agent makes in this repository.

## Explicitness

Branches and pull requests change what the user has to review, so act on them only when the user says so explicitly, or after you ask directly and get an explicit yes. A request to commit, push, prepare, or run CI is not a request for a new branch or pull request. When unsure, ask.

Pull requests are the costlier mistake: a PR number is permanent and cannot be taken back. A wrong branch is cheap to fix, until a pull request is opened from it.

## Commits

- **Signed when possible.** Sign with the GPG key (`git commit -S`). If there is no key or signing fails, commit with `--no-gpg-sign` and say so in your report. Never change the git signing config.
- **Your lines only.** Other agents edit this working tree in parallel, so stage only the lines this thread changed. Stage whole files only when every change in them is yours; for mixed files, stage just your hunks with `git apply --cached <patch>`. Confirm `git diff --cached` before committing. Never use `git add -A`, `git add .`, or `git commit -a`.
- **Format:** plain Conventional Commits (`type(scope): subject` or `type: subject`), lowercase after the colon.

## Branches

- **Descriptive `t3/` name.** Name branches `t3/<short-kebab-description>` after the feature or fix. Never leave a branch named after an issue number (such as `t3/issue-63`): rename the part after `t3/` once you load the issue into context, before pushing or opening a PR.
- **Rename, never fork.** When renaming a branch, rename it in place with `git branch -m t3/<short-kebab-description>` before the first push or PR so no extra branch is left behind.
- **Stay on the thread's branch.** Follow-up work in a thread is committed to that thread's branch, including work handed to delegates. Branch off it only when the user explicitly asks. A new branch starts from `main`, or from the parent PR's branch when stacking.

## Pull Requests

- **Explicit only.** Open, close, or retarget a PR only when the user explicitly asks or confirms.
- **Draft until mergeable.** Open every PR as a draft (`gh pr create --draft`). Mark it ready only when its work is done, CI is green, nothing blocks it, and you would be happy for the user to merge it now. If that stops being true, turn it back into a draft (`gh pr ready --undo`).
- **Target `main`,** or the parent PR's branch when stacking. Open it from the `t3/` branch.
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
  - `## Evidence` (UI and motion changes only, see PR Evidence; it does not count towards the 40 lines)
- **Approval** belongs to humans. Leave reviews as comments; never approve a PR.
- **CI after every push.** GitHub skips the `ci` workflow on PRs that conflict with `main`. After each push, run `gh pr view <n> --json mergeable` and `gh run list --branch <branch>`, and call the PR green only when the `ci` run for the head SHA passed.

### PR Labels

- **Keep PRs light.** Apply only matching `risk:*` labels (`risk: breaking`, `risk: data-migration`, `risk: security`), plus `kind: motion` or `kind: ui-ux` when PR evidence applies.
- **Keep issue-only labels off PRs.** Never put `needs:*`, `agent-ready`, or `area:*` on PRs.

### PR Evidence

- **UI changes** need before and after screenshots. New UI needs only the after.
- **Clips are your call, made on purpose.** For every UI change, ask whether a still can show it. Add before and after clips (≤10s MP4) when the change is in how something moves, appears, leaves, or responds to a tap, drag or scroll. If you changed animation or timing and leave clips out, say why in one line under `## Evidence`. Passing animation tests are not a reason: they prove the motion works, not how it looks.
- **Match both sides.** Capture before and after at the same route, data, theme, viewport, scroll position and crop, so the change is the only difference.
- **In the PR body, never a comment.** Put screenshots and clips under `## Evidence`, right below `## Verification`, in the template below. Only long logs may go in a PR comment, linked from `## Verification`.
- **One `<details>` block per distinct change,** not per place it appears. Open the first and leave the rest closed. The summary is the change in bold, then the tags that apply: `screenshots`, `motion`, `new` (no before). The first line inside names the route, any other places it appears, the data and the theme.
- **Screenshots:** a Before | After table with a Desktop (1280×800) and a Mobile (390×844) row. When only one of them applies, drop the other row and the label column. When there is no before, drop the Before column.
- **Motion:** record with Playwright's `recordVideo` and convert to MP4 with `ffmpeg`. Stack the clips, each with a caption naming the interaction. Put each video URL on its own line, never in a table, or GitHub shows a link instead of a player.
- **Upload to GitHub, never commit.** Open the PR first, upload via the `pr-evidence` skill (`https://github.com/user-attachments/assets/…`), and keep evidence out of the repository.
- **Make the change obvious.** Crop tightly to the changed region (or annotate/highlight the exact element) and let the block's summary say what changed. Use the dark theme by default; add light only when the change depends on the theme.
- **Check every screen it changes:** when a shared component or field changes, inspect every screen that renders it, and include evidence only for screens where it looks or behaves differently.

````markdown
<details open>
<summary><b>Settings form saves on blur</b> · screenshots · motion</summary>

`/settings` (also `/onboarding`) · seeded account · dark

<table>
  <tr><th></th><th>Before</th><th>After</th></tr>
  <tr>
    <td><b>Desktop</b></td>
    <td><img src="https://github.com/user-attachments/assets/…" width="480"></td>
    <td><img src="https://github.com/user-attachments/assets/…" width="480"></td>
  </tr>
  <tr>
    <td><b>Mobile</b></td>
    <td align="right"><img src="https://github.com/user-attachments/assets/…" width="240"></td>
    <td align="left"><img src="https://github.com/user-attachments/assets/…" width="240"></td>
  </tr>
</table>

**Before** · edit a field and tab away

https://github.com/user-attachments/assets/…

**After** · edit a field and tab away

https://github.com/user-attachments/assets/…

</details>
````

Keep the blank lines after `</summary>` and before `</details>`, or GitHub shows the Markdown as raw text.

## Issues & Labels

- **Keep layers separate.** Native GitHub Issue Types (`Bug`, `Feature`, `Task`), Projects fields (`Status`, `Priority`, `Size`), and native Sub-issues/Blocked-by replace redundant labels.
- **Respect readiness gates (`needs:*` vs `agent-ready`).** Stop and resolve `needs:*` with the user before writing code; never leave both `needs:*` and `agent-ready` on the same issue.
- **Use the repo's existing labels** (`gh label list`): 1–3 per issue, 4 max with `risk:*`.
