# Equivalence harness boundaries

How to run it and what it compares: "Equivalence: did anything visible change?" in `tests/README.md`. What it cannot see:

- Chromium runs with `--disable-partial-raster`, so only final-state rendering is compared; a bug in partial or incremental repaint is out of reach.
- Seeding waits for the app's own `seeded_v2` meta marker, a bootstrap convention outside the Dexie schema; if a refactor drops it, every case times out (a failed run, never a pass).
- The base build is cached by commit SHA only; a changed toolchain or build-time environment is not detected, so delete `~/.cache/finpoint-equivalence/<sha>` after changing either.
- A lock left by an interrupted run is never taken over automatically, since two runs that both judged it dead could proceed together; the run stops with exit 2 and names the file to delete.
- While a modal opens, the harness waits until the hidden nodes' sampled shapes (tag, class, child count) stop changing for 600 ms; a swap to a same-shaped node goes unnoticed there, but the full body tree and pixels are still compared after it.
