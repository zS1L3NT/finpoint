# Commit Guide

Rules for every commit, branch, and pull request an AI agent makes in this repository.

<!-- setup-conventions:generated-start -->

## Explicitness

Branches and pull requests change what the user has to review, so act on them only when the user says so explicitly, or after you ask directly and get an explicit yes. A request to commit, push, prepare, or run CI is not a request for a new branch or pull request. When unsure, ask.

Pull requests are the costlier mistake: a PR number is permanent and cannot be taken back. A wrong branch is cheap to fix, until a pull request is opened from it.

## Commits

- **Signed only.** Commit with `git commit -S` using the GPG key. Before the first commit, confirm `git config gpg.format` is unset or `openpgp` and `git config user.signingkey` names a key listed by `gpg --list-secret-keys`. With no GPG key, or if signing fails, leave the changes uncommitted and tell the user. Never pass `--no-gpg-sign` or disable `commit.gpgsign`.
- **Your lines only.** Other agents edit this working tree in parallel, so stage only the lines this thread changed. Stage whole files only when every change in them is yours; for mixed files, write a patch holding just your hunks and stage it with `git apply --cached <patch>`. Before committing, confirm `git diff --cached` contains your changes and nothing else. Never use `git add -A`, `git add .`, or `git commit -a`.
- **Format:** `<gitmoji>🤖 <message>`, for example `✨🤖 add CSV export to reports page`.
  - `<gitmoji>` is the emoji from [gitmoji.dev](https://gitmoji.dev) that best fits the change; 🤖 marks the commit as AI-made.
  - `<message>` starts lowercase and uses uppercase only where necessary: proper nouns, acronyms, identifiers.

Common gitmojis (full list at [gitmoji.dev](https://gitmoji.dev)):

| Emoji | Change                         | Emoji | Change                       |
| ----- | ------------------------------ | ----- | ---------------------------- |
| ✨    | new feature                    | ♻️    | refactor                     |
| 🐛    | bug fix                        | 🚑️    | critical hotfix              |
| 🩹    | simple non-critical fix        | 🔥    | remove code or files         |
| 📝    | documentation                  | 💡    | source code comments         |
| 🎨    | structure or formatting        | ⚡️    | performance                  |
| 💄    | UI and style files             | 🚸    | user experience              |
| ✅    | add or update tests            | 🧪    | add a failing test           |
| 🔧    | configuration files            | 🔨    | development scripts          |
| ➕    | add a dependency               | ➖    | remove a dependency          |
| ⬆️    | upgrade dependencies           | ⬇️    | downgrade dependencies       |
| 🏷️    | types                          | 🦺    | validation                   |
| 🥅    | catch errors                   | 🔒️    | security or privacy          |
| 🗃️    | database                       | 🚚    | move or rename               |
| 💚    | fix CI build                   | 👷    | CI build system              |
| 🙈    | .gitignore                     | ⚰️    | remove dead code             |
| 💬    | text and literals              | ✏️    | typos                        |
| 🏗️    | architectural change           | 💥    | breaking change              |
| ⏪️    | revert                         | 🔀    | merge branches               |

## Branches

- **Descriptive `ai/` name.** Name branches `ai/<short-kebab-description>` after the feature or fix, independent of the AI tool. Never leave a branch named after an issue number (such as `ai/issue-63`): if you only have the issue number when the branch is created, rename it once you load the issue into context, before pushing or opening a pull request.
- **Rename, never fork.** When renaming a tool-named branch (`claude/`, `codex/`, `t3code/`) or an issue-number branch, rename it in place with `git branch -m ai/<short-kebab-description>` before the first push or pull request, so no extra branch is left behind. `git switch -c` or `git checkout -b` would create a second branch instead.
- **Stay on the thread's branch.** Follow-up work in a thread is committed to that thread's branch, including work handed to delegates. Branch off it only when the user explicitly asks; otherwise ask first.
- **Branch from `main`.** A new branch starts from `main` unless the user explicitly asks for a branch based on another one, for example a large sub-feature with its own review.

## Pull Requests

- **Explicit only.** Open a pull request only when the user explicitly asks for one, or after you ask directly and the user explicitly confirms that specific PR. The same applies to closing, retargeting, or stacking one.
- **Target `main`.** A pull request targets `main` unless the user explicitly approves a stacked PR.
- Open it from the `ai/` branch.
- **Title:** a plain sentence with the first letter capitalized and no emoji, for example `Add CSV export to reports page`.
- **Body:** write it with the `/pr` skill (mattpocock's).
- **Approval** belongs to humans. Leave reviews as comments; never approve a pull request.

### PR Labels

- **Keep PRs light.** Commits carry gitmoji and linked `Closes #<n>` issues carry full taxonomy, so most PRs need no manual labels.
- **High-signal triggers only.** When opening or updating a PR, apply any matching `risk:*` label (`risk: breaking`, `risk: data-migration`, `risk: security`), plus `kind: motion` or `kind: ui-ux` when PR evidence applies.
- **Keep issue-only labels off PRs.** Never put `needs:*`, `agent-ready`, or `area:*` on PRs.

### PR Evidence

- **UI changes** need before and after screenshots; **motion or timing changes** also need short before and after clips.
- **Upload to GitHub, never commit.** Open the pull request first, since uploads go through its comment box. With the `pr-evidence` skill, upload through it; without it, drop the files into the comment box in a signed-in browser, copy the `https://github.com/user-attachments/assets/…` URLs, and discard the comment. Keep evidence out of the repository, including `.github/pr-assets/`.
- **One block per distinct change, not per place.** Under `## Evidence`, add one `<details>` block for each change a reviewer would see differently. The same component in several routes or forms gets one block, with the other places named on its first line. Skip any block whose screenshots would repeat another's. Open the first block (`<details open>`) and leave the rest closed.
  - **Summary line:** the change in bold, then the tags that apply: `screenshots`, `motion`, `new` (no before state).
  - **First line:** the route (plus any other places it appears), the data state, and the theme.
  - **Screenshots:** a Before | After table with a Desktop (1280×800) and a Mobile (390×844) row, same route, data, theme, and crop on both sides. Write `—` for a new UI's Before. Add a Dark row only when the change depends on the theme. In the Mobile row, align Before right and After left (`<td align="right">`, `<td align="left">`) so the phones sit side by side.
  - **Motion:** a Before and an After MP4 (10 seconds or less, same viewport), stacked, each with a one-line caption naming the interaction. Put each video URL on its own line, never in a table, or GitHub shows a link instead of a player.
  - **Blank lines:** leave one after `</summary>` and one before `</details>`, or GitHub shows the Markdown as raw text.

Repeat this block for each distinct change:

````markdown
<details open>
<summary><b>Settings form saves on blur</b> · screenshots · motion</summary>

`/settings` (also `/onboarding`) · seeded account · light

#### Screenshots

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

#### Motion

**Before** · edit a field and tab away

https://github.com/user-attachments/assets/…

**After** · edit a field and tab away

https://github.com/user-attachments/assets/…

</details>
````

## Issues & Labels

- **Keep layers separate.** Native GitHub Issue Types (`Bug`, `Feature`, `Task`) classify work; GitHub Projects fields track `Status`, `Priority`, and `Size`; native Sub-issues, Blocked-by links, and Close reasons replace `blocked`, `duplicate`, `wontfix`, and `invalid`. Never create labels that duplicate those layers.
- **Respect readiness gates (`needs:*` vs `agent-ready`).** If an issue carries any `needs:*` label (`needs: decision`, `needs: design`, `needs: research`, `needs: repro`), stop before writing code and resolve the open question with the user first. Remove `needs:*` once resolved; never leave both `needs:*` and `agent-ready` on the same issue.
- **Stay within `.github/labels.yml`.** Use 1–3 labels per issue (4 max when `risk:*` applies), drawn from `.github/labels.yml` when present. Keep repo-specific `area:*` labels below its closing generated marker so `setup-conventions` reruns preserve them.

<!-- setup-conventions:generated-end -->

## Finpoint Additions

- **Assignee:** assign every pull request to its owner, `zS1L3NT`, when opening it (`gh pr create --assignee zS1L3NT`).
- **Find the PR before you branch.** When work is tied to a PR the operator already opened, find it by the head commit (`gh pr list --state open --search <HEAD sha>`), not only by the current branch name, and push only to its head branch. Never open another PR for it.
- **CI after every push.** GitHub does not run the `ci` workflow on a pull request that conflicts with `main`, so a PR can look green with no `ci` run at all. After each push, run `gh pr view <n> --json mergeable` and `gh run list --branch <branch>`, and call the PR green only when the `ci` run for the head SHA passed.

### PR Evidence

- **Dark theme.** Take screenshots in the dark theme. Add a Light row only when the change depends on the theme.
- **Check every screen it changes:** when a shared component or field changes, look at every screen that renders it, then give a block only to the screens where it looks or behaves differently (see *One block per distinct change*).
