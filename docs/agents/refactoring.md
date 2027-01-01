# Refactoring

Read this before you move, rename or delete a file, function or module, and before you query the project graph.

## Refactor traps

- `scripts/check-tests.ts` `STABLE` is the list of `src/logic` and `src/core` function names that `tests/logic` may import. It matches the name where a function is defined, following re-exports, so moving a function between modules is fine, but renaming one, or a test importing a name not on the list, fails `bun run check:tests` (`imports`).
- `tests/proofs/*.diff` are sabotage patches that `check:tests` (`proofs`) must `git apply --check` against the working tree. A rename, a moved function or edited context lines in a patched file breaks its patch: rebuild the patch against the new code, and prove it red again with `bun run prove-red` (`verify` docs, step 5).
- `scripts/mutation.ts` `TARGETS` maps every `src/logic/<module>.ts`, every `src/core/<module>.ts` as `core/<module>` and every `src/mcp/<module>.ts` as `mcp/<module>`, to the test files that cover it, and `tests/tools/mutation.test.ts` requires its keys to equal the module list: add, rename or delete a logic, core or MCP module and its entry together.

## Project graph

- T3 builds `graphify-out/` on every new worktree through the Finpoint project's run-on-worktree-create script, `graphify update .`. In a T3 worktree, query it first (`graphify path`, `graphify explain`, or `graphify-out/graph.json`) for symbol, dependency and change-impact questions. For "which files and tests is this feature", use the Codebase Map instead.
- The graph is a snapshot from when the worktree was created and is never committed. Rerun `graphify update .` (structural only, no API key, a few seconds) after moving or renaming files, or when the graph disagrees with the source.
- A checkout made outside T3 (a plain clone, CI, another tool) has no graph until it runs that command.
- Check every graph finding against the current source.
- If `graphify` is missing or fails to run, say so in your report and carry on with search. A broken graph tool never blocks a task.
