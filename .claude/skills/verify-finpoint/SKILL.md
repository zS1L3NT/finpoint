---
name: verify-finpoint
description: Verify a change to Finpoint (the local-first finance tracker in this repo) with its own Playwright and Bun suites. Use before calling any change to app/, src/, tests/, lint/ or scripts/ done, when choosing which tests to run, proving a guard red, comparing screens with a refactor's base, measuring mutation, or deciding whether a failure is a flake.
---

# Verify Finpoint

The recipe is vendor-neutral and lives in the repo's docs, so every agent reads the same copy. Read [`docs/agents/verify/README.md`](../../../docs/agents/verify/README.md) and follow it: the rules that never bend, the ladder, the evidence to report and the cleanup. Pick the test files from its [feature map](../../../docs/agents/verify/features/README.md). Run `docs/agents/verify/doctor.sh` first.
