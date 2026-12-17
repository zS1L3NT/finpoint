# Domain docs

This repo uses a single-context domain layout.

## Before exploration

- Read `CONTEXT.md` for canonical terms and avoided aliases.
- Read `docs/decisions.md` before changing behaviour or copy. It is the operator's register of product decisions, and a decision changes only when the operator says so.
- Read relevant decisions under `docs/adr/`, when present.
- Read `GLOSSARY.md`, when present, as supplementary documentation.
  Surface any conflict with `CONTEXT.md` rather than silently overriding it.

Missing optional documents do not block work.

## Writing

Use the canonical vocabulary in specs, tickets, code, and tests.
Surface conflicts with existing ADRs before changing the documented behavior.
