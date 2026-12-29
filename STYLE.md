# Style Guide

Code style. `docs/agents/enforcers.md` names what enforces each rule. Project commands, setup, verification, domain notes, and agent conduct live in AGENTS.md; commit, branch, and pull request rules live in COMMIT.md.

<!-- setup-conventions:generated-start -->

## Code Style

### Core

Every line earns its place by carrying behavior, clarity, reuse, or a constraint. The local area is the authority on what "clean" means: before changing code, read the equivalent files (siblings, similar screens, shared utilities), the call sites and what callers pass, and the local declaration order. Preserve behavior unless a change is explicit.

### Earning Its Place

- Delete props, branches, imports, wrappers, and helpers that carry nothing.
- Write one-off logic inline. Abstract only for real reuse or where the repo already has a matching shared pattern.
- Keep simple logic simple, free of defensive layers and line-heavy rewrites.
- Treat comments as code with intent. Keep those recording rationale, workflow notes, constraints, temporary options, domain caveats, or non-obvious positioning; remove only the stale, misleading, or boilerplate.

### Grouping And Order

- Group variables, callbacks, derived values, effects, handlers, render blocks, and helpers by feature, with spacing marking each group. Long mixed lists of unrelated state, formatting values, handlers, and config get split by feature.
- Order by dependency and reading flow: inputs, derived values, actions, rendering.
- Declaration order is a first-class convention. Learn it from nearby files and keep equivalent declarations in the same relative order across the file, folder, and project. Typical layers: identity/core inputs, dependencies, state, derived values, operations, primary entry points, extracted helpers, then private/nested support types.
- Hard constraints win: temporal dead zones, hook/lifecycle rules, type inference, initialization order, dependency injection, visibility, compile rules. When exact order is impossible, use the closest valid order and let spacing show the intended grouping.
- Keep framework groups contiguous: decorators/attributes/property wrappers, injection, request validation, query/mutation state, lifecycle hooks, render/body output, route handlers, tests, helpers.

### Variables And Names

- Inline weak variables: those that only rename a short expression, are used once, or add more scope clutter than clarity. Repeating a harmless expression two or three times is fine when it keeps code tighter.
- Keep a variable when it prevents duplicated expensive work, stabilizes a reference, captures a side effect safely, narrows a type, or names a genuinely important concept.
- Names are compact but complete: one word when context makes it clear, longer only when the missing detail would be ambiguous. Short locals (`data`, `item`, `value`, `result`, `props`, `p`, `r`, `x`) suit small scopes like closures, maps, filters, reducers, and tiny helpers.
- Rename only when context fails to identify the concept, and rename toward plain, never clever.

### APIs, Arguments, And Props

- Define only the fields, parameters, props, request values, and options actually needed, with names, types, and order matching equivalent local APIs.
- Order definitions by importance: identity/core data, dependencies, callbacks/actions, then presentation/config/options.
- Order call sites (arguments, named parameters, object fields, JSX props, payloads, test data) to mirror the callee's definition.
- Keep a list on one line while it reads well; past that, one item per line with no blank lines inside the list.

### Consistency

- Match the dominant nearby pattern for imports, types, class/struct/function layout, hook/lifecycle placement, export shape, route/helper usage, and UI/API composition.
- File and module boundaries are style too: follow the repo's existing split.
- Where the repo is inconsistent, follow the local folder/file pattern.
- Call out the scope before changing a shared convention across many files.

## React / TypeScript Style

- Group imports in the local order: external libraries, local components, UI primitives, constants/history/hooks, libs, types, generated routes/helpers.
- Use `type` imports where the repo does, and match its React type style (`React.ReactNode` vs imported `ReactNode`).
- Use small inline prop types for one-off components and named types for reused/shared surfaces, matching nearby files.
- Order props by how the component reads: core data, external data collections, open/state controls, callbacks/actions, then optional trigger/render/config.
- Common component flow: history/navigation helpers, fetch/query hooks, local state, form/error helpers, effects, derived values, form/table setup, handlers, selected JSX fragments, return.
- Reach for `useMemo`, `useCallback`, and extra helper components only when the codebase already does or identity/performance constraints are real.
- A variable holding a JSX fragment earns its place when it makes a large return readable.
- Short callback names suit tight scopes: `s`, `r`, `p`, `row`, `field`, `value`, `prev`, `event`.

<!-- setup-conventions:generated-end -->

## Finpoint Style Additions

- TS/TSX uses tabs via Biome.
- Use `import type` for type-only dependencies and `React.X` for React types.
- Controlled dialog/sheet props use `isOpen`/`setIsOpen`.
- Comments follow pstack's no-comments rule, which overrides "Treat comments as code with intent" above. A comment stays only for a constraint outside our code (a library, browser or platform rule), a public contract the signature cannot show (ordering, atomicity, exceptions), a compatibility reason (old data or hashes that must still match), or a license. When a comment explains our own code, reshape the code (name, type, extract) and delete the comment.
- Module headers in `src/logic` and `src/data` state only what the module owns and its invariants.
- Inspect equivalent existing flows before implementing. Mirror local route, page, form, dialog, and table patterns.
- Keep one implementation per shared domain rule/helper. Reuse existing components/helpers, or extract the smallest shared helper that matches the local style.
- When a display rule changes globally, centralize it in the shared table/component/utility path when practical.
- Keep code dense and direct: avoid one-time-use variables, derived structures, extra scopes, callback blocks, and helper names unless they materially improve readability.
- Prefer shorter expressions and fewer lines while preserving clarity.
- Do not deviate from library defaults or use hacky methods unless necessary. Deep-dive into the library before choosing a workaround.
- Code scoped to one component should stay in that component file.
- Generic logic that is not specific to one hook/component/page belongs in an appropriate shared utility.

- Every `.ts`/`.tsx` filename is kebab-case (`export-import.ts`). Use camelCase locals; retain snake_case for persisted fields.
- Logic functions read in three blocks separated by blank lines: validate input, fetch/persist via Dexie, then return.
- Form dialogs surface `ValidationError` through `useApiFormErrors`.
- Build application route strings with `src/routes.ts` helpers.
- Make logic return types describe the actual data, including nullability and allocation pivots, rather than using `as unknown as` in UI.

## Copy

- Use sentence-case labels and British spelling, including “Colour”, “organise”, “authorisation”, “licence” and “adviser”. Make nouns and verbs count-aware (1 Allocation carries over, 2 Allocations carry over); use `pluralize` for counted nouns.
- Capitalise a domain noun wherever it names the thing: Record, Statement, Account, Category, Subcategory, Budget, Monthly Budget, Allocation, Location, Treatment and People, in labels, empty states, toasts, validation messages and aria-labels. “Google account”, a bank's own column names and generic uses of the word keep ordinary case. “All budgets” (D-024) and the tab names “Fix Duplicates” and “Replace Pending” stay as they are.
- A status phrase is capitalised in running text (D-102): Incomplete Record, Pending Statement, Unallocated Statement, Unbudgeted spending Record. A two-word domain name capitalises both words (D-103): Monthly Budget, Statement Rule. The Records create action is Create Record.
- Use allocate/Allocation for a Statement and a Record, attach/detach for a Budget and its Records. Confirmed is the opposite of Pending; “imported” says where a Statement came from and may also be Pending.
- One action has one name: Create Budget, Create Monthly Budget, Create Statement Rule, Create Statement and Create Record read the same in the page trigger, the dialog title and the submit button, and each edit dialog is Edit <Entity>. Never “New <Entity>” or “Create a <entity>”; the Importer's “New Account” option is a choice, not an action, and a “New” badge is not a trigger.
- A sidebar item and its page carry one name (Statement Rules, not Rules). An action names the sheet it opens: “Allocate to Incomplete Record”, while the tab stays “Allocate to Records”.
- A Budget's amount is “Budget amount” in labels, chart references and details, never limit, target or cap (CONTEXT.md). Code comments and identifiers may keep the old word.
- “Privacy Policy” and “Terms of Service” keep Title Case: they are the names of the documents, an exception to sentence case.
- Name the page the user sees, never the internal “Allocator”: Workflows, or Allocate to Records. Instructions name the current visible page/tab label; financial labels name the computed quantity. Shared Record copy applies to every treatment.
- Every page has exactly one plain line under its title (the required `subtitle` of `PageHeader`), and no page has a kicker above it. A description earns its place elsewhere: leave out a card, dialog, sheet or field description, and a chart footnote, when the title, label, legend or control already says it, and never tell the user to click, tap, select, hover or choose for a standard control. Keep one only for what the user cannot see: what a figure includes or excludes, how it is computed, a non-obvious scope, or a consequence (what an empty field means, what a delete or restore removes). Put such a fact in the placeholder or a short hint, not a sentence of instruction. Where removing one leaves an empty row or slot, close the gap.
- UI copy uses a plain hyphen, never an em or en dash (D-100). A range is `days 1-14`, `1 Dec - 5 Dec` or `$10 - $50`: spaced for dates and amounts, unspaced between two bare numbers, and never written with “to”. Show a missing value as `-`.
- A search placeholder keeps its three dots (D-101); a progress label uses `…`; a “Show more” control names its action (“Show 3 more Categories”), with no leading ellipsis.
- Reserve “unsaved” for unpersisted edits; persisted changes awaiting Drive use “Changes waiting to sync”.
- A validation message names a field as its form shows it: “The Colour field is required.”, never the stored key. A key that reads differently on screen gets its label in `FIELD_LABELS` in `src/logic/validate.ts`, and the persisted key stays.
- Privacy/storage copy distinguishes financial data from auth data and lists the cookies actually used. Import errors name the actual file format.

## Motion and polish

- Keep motion values/presets reused across files in `src/lib/motion.ts`. Timed UI motion lasts at most 300ms per animation; chart data intro is 450ms. Springs use the shared presets.
- Specify an explicit duration and `ease-out` with app-owned CSS `transition-*` classes; make transform transitions respect reduced motion.
- Interactive list rows give colour press feedback without scaling. Removing rows on the same page preserves row identity and does not replay the entrance cascade.
- In a selectable table, a selected row that leaves the list (an action consumed it) fades out and the rows below slide up into its place; unselected removals (search, filters) stay instant.
- Framer `layout` on anything holding text whose size can change is `layout="position"`, so a resize never scale-squashes its contents.
- On touch (`@media (pointer: coarse)`, not a screen width) the root `html` font size scales to `115.625%` (`18.5px` at default `16px`) so the whole app scales together in proportion and `text-sm` fields sit above iOS Safari's `16px` auto-zoom floor (`16.1875px`). Inputs in `src/components/ui` keep `pointer-coarse:text-sm` past `md:`, and a button that acts as a field takes `FIELD_TRIGGER` (`src/components/form/field.tsx`) so form controls match inputs without inflating heights separately. Mouse-driven desktops keep the `16px` root.
- Changing numbers use `tabular-nums`; use `tracking-tight` only at `text-lg` and larger, and write 11px micro text as `text-[0.6875rem]`.
- Positive money uses the `creative` token, except in Replace Pending, Fix Duplicates and their reviews, where every amount is plain text. Icons over user-chosen colours choose a contrasting foreground.
