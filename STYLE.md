# Style Guide

Code style, and the table at the end that names what enforces each rule. Project commands, setup, verification, domain notes, and agent conduct live in AGENTS.md; commit, branch, and pull request rules live in COMMIT.md.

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

Project-specific code style rules preserved from the previous guide.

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
- Changing numbers use `tabular-nums`; use `tracking-tight` only at `text-lg` and larger, and write 11px micro text as `text-[0.6875rem]`.
- Positive money uses the `creative` token, except in Replace Pending, Fix Duplicates and their reviews, where every amount is plain text. Icons over user-chosen colours choose a contrasting foreground.

## Rule → enforcer

What fails when a rule is broken. *review* means nothing mechanical checks it, so a reviewer must. CI runs `bun lint:check`, `bun types:check`, `bun run types:e2e` and `bun run check:tests` in its `checks` job, `bun test` in `domain`, and the browser groups in `core` and `animations`. Equivalence, mutation and prove-red run on the Mac, not in CI. Add a row when you add a rule or an enforcer.

| Rule | Enforcer | Fails when |
| --- | --- | --- |
| Tabs, double quotes, no semicolons, 100 columns, trailing commas, sorted imports | Biome formatter and `organizeImports` (`bun lint:check`) | the file differs from `bun lint` output |
| `const`, no `var`, no `arguments`, awaited promises, no empty blocks | Biome rules in `biome.json` (`useConst`, `noVar`, `noArguments`, `noFloatingPromises`, …) | a rule set to `error` fires |
| No unused imports or variables, no `!` assertions | Biome `warn` rules | warning only: `bun lint:check` still passes |
| `src/components/ui/**` and `tests/tools/lint-fixtures` are not linted | `files.includes` in `biome.json` | never: nothing flags a style slip there |
| Types describe the data | `bun types:check`, `bun run types:e2e` | `tsc` reports an error (whether a type is the true shape of the data: *review*, since `tsc` only checks that the types agree) |
| No `as unknown as` in UI | `lint/double-cast.grit` | a cast of `as unknown as X`, or `(x as unknown) as X`, in `app/`, `src/components/` or `src/hooks/` |
| UI reads data through `src/logic/*`; only `app/providers.tsx` imports `@/data/*` outside `src/logic` | Biome `noRestrictedImports` (`bun lint:check`), the first override that lists it in `biome.json` | a file in `app/` or `src/` outside `src/logic`, `src/data` and `app/providers.tsx` imports `@/data` or a relative path into a `data/` folder, by `import`, `import type`, `export … from` or `import()` |
| Persistence sits below logic and UI: `src/data` imports only `src/lib`, `src/routes` and types | Biome `noRestrictedImports` (`bun lint:check`), the `src/data/**` override in `biome.json` | a file in `src/data` imports `@/logic`, `@/components`, `@/hooks`, `@/history` or an `app/` path, aliased or relative |
| Pages take no props except a dynamic route's `{ params }` | `check:tests` `pages` | a page's default export takes any other parameter, such as `searchParams` or `props` |
| Filters and pagination live in URL search params | *review* | nothing: whether a piece of state belongs in the URL is a design choice, and no syntax marks it |
| Interactive routes are `"use client"`; privacy and terms stay server components | `check:tests` `pages` | an `app/**/page.tsx` other than privacy and terms lacks the directive, or privacy or terms has it |
| No loading copy, skeleton or empty state while a live query is `undefined` (D-010) | browser test, `tests/features/shell.e2e.ts` | a route paints placeholder copy while the database opens |
| A list's parse, Clear and count derive from its `FilterSpec` | `tests/logic/filter-params.test.ts` against `filter-params.base.json` | an answer differs from the recording |
| Bank copies pair as they did at d5fd647a, in every read that shows one | `tests/logic/pending-copies-baseline.test.ts` against `pending-copies.base.json` | a pair differs from the recording |
| Learned Record suggestions answer as they did at dfc4e416, in values, order, reasons and ties | `tests/logic/suggestions.test.ts` and `suggestions-at-scale.test.ts` against `suggestions.base.json` | an answer differs from the recording |
| An import answers and stores what it did at f52fb93f: counts, refusals, order, clocks, currency values, kept Allocations | `tests/logic/importer-baseline.test.ts` against `importer.base.json` | an answer or a stored row differs from the recording |
| Dexie change: bump the version, add an `upgrade` block, never edit an old block | `tests/logic/migrations.test.ts` opens each older version's database (an edited old block: *review*, since an edited block still opens, and only the history of the file shows the edit) | an upgrade loses or breaks rows |
| Validation errors are `ValidationError` from `Validator`, Laravel-shaped | `lint/validation-error.grit`; whether a single-field failure after a read is the right call: *review* | `new ValidationError(...)` in `src/logic` outside `validate.ts` takes anything but one field's `{ field: [message] }`: a second key, a spread, an `errors` variable (a message array nested deeper than `[a, b[0]]`: *review*) |
| A Dexie transaction's scope function is `async` | `lint/async-transaction.grit` and a domain test, `tests/logic/records.test.ts` | the last argument of `db.transaction(...)` in `src/logic` or `src/data` is an arrow function without `async`, or a save made while Records are read reports a failure |
| A validation message shows the field's on-screen name (Colour, not color) | `tests/logic/monthly-budgets.test.ts` and `tests/logic/categories.test.ts` | `Validator.text` falls back to the stored key where the form says Colour |
| Route strings come from `src/routes.ts` | `lint/routes.grit`; a test holds the plugin's segment list to `src/routes.ts` | a string starting with `/` is an `href` or `to` value, the argument of `router.push`, `router.replace`, `router.prefetch`, `redirect` or `pathname.startsWith`, or is compared with `pathname`; or a string starts with the first segment of an app route (`"/accounts"`, `"/budgets/"`, `` `/allocator/pending?…` ``) wherever it stands, in `app/` or `src/components/`; static assets (`/accounts/logo.svg`) pass (a path held under `"/"` alone, or joined from pieces: *review*) |
| `src/lib/city-list.ts` is regenerated, never edited | its `Do not edit` header, *review* | nothing: a generated file edited by hand is still valid TypeScript, and CI has no GeoNames input to regenerate it from |
| `src/components/icon-packs/` holds every icon lucide can load by name, and is regenerated, never edited | `tests/tools/icon-packs.test.ts` | a name, its order or its icon differs from the installed `lucide-react`, as after an upgrade without `bun scripts/icon-packs.ts` |
| `import type` for type-only dependencies | Biome `useImportType` (`bun lint:check`) | a type-only import is written as a value import |
| Kebab-case filenames | Biome `useFilenamingConvention` (`bun lint:check`) | a file in `app/`, `src/` or `tests/` has a name that is not kebab-case (`[id]` and `(group)` folders pass) |
| `React.X` types, not React types imported by name | `lint/react-types.grit` | `import type { X } from "react"` or `import { type X } from "react"` in `app/` or `src/` |
| Comments only for external constraints, public contracts, compatibility and licenses | *review* (the no-comments pass) | nothing: whether a comment explains our own code needs judgment |
| `isOpen`/`setIsOpen`, declaration order | *review* | nothing: a prop named `open` is not always a dialog's (a `SelectionBar` has one), a prop name needs the meaning of the prop, and order is relative to the neighbours |
| Logic functions read validate, persist, return; form dialogs use `useApiFormErrors` | *review* | nothing: the order is the shape of a function body, and the Record creator and editor handle errors themselves on purpose |
| Clear filters is a quiet ghost button (D-005) | `lint/D-005.grit` | `variant="destructive"`, or Clear without `variant="ghost"`, in `src/components/table/filter-bar.tsx` |
| No `SidebarRail` (D-013) | `lint/D-013.grit` | it is imported or rendered in `app/` or `src/` |
| Records are incomplete, never pending (D-025) | `lint/D-025.grit` | UI text says "pending Record" |
| Card descriptions are one short line, with no totals or instructions (D-039) | `lint/D-039.grit`; line length and other totals/instructions: *review* | a `CardDescription` holds digits or click, tap, select, hover or hold |
| One wrapper per field, no negative margins (D-061) | `lint/D-061.grit`; wrapper structure: *review* | a negative margin in `src/components/form` or `dialogs` |
| Search placeholders read `Search <things>...` (D-101) | `lint/D-101.grit` | a `placeholder` or `searchPlaceholder`, as a JSX attribute or an object key, starts with "Search" and does not end with `...` |
| No em or en dash in UI copy, ranges included (D-100) | `lint/D-100.grit`; a range written with “to” in place of a hyphen: *review* | a UI string, JSX text or template chunk holds U+2013 or U+2014 |
| Status phrases are capitalised in running text (D-102) | `lint/D-102.grit` | UI text says "incomplete Record", "pending Statement", "unallocated Statement" or "unbudgeted spending Record", or any of them with the second word in lower case |
| Two-word domain names capitalise both words, and the create action is Create Record (D-103) | `lint/D-103.grit` | UI text says "monthly budget", "Monthly budget", "statement rule", "Statement rule", or "Create New Record" |
| One action has one name: Create <Entity> and Edit <Entity>, never New or Create a | `lint/create-action.grit`; that every trigger, title and button of an entity agree: *review* | a UI text that is only “New <Entity>”, “Create a <Entity>”, or Create/Edit with a lower-case entity or a bare “Rule” (“New Record”, “Create a Budget”, “Create rule”, “Edit Rule”), for Record, Category, Subcategory, Budget, Monthly Budget, Statement Rule, Pending Statement and Statement (a “New” badge, “New to Finpoint?” and “New Account” pass) |
| A Budget's amount is “Budget amount”, never limit or target | `lint/budget-amount.grit` | UI text says Budget limit, Budget target, Monthly target, target amount, target spend, spending limit or over/under limit |
| Every page has a subtitle under its title and no kicker above it | `bun types:check`: `subtitle` is a required prop of `PageHeader`, which has no `description` or `icon`; whether the line is plain and short: *review* | a page renders `PageHeader` without `subtitle`, or passes `description` or `icon` |
| Page and sidebar names agree, an action names the sheet it opens, “Privacy Policy” and “Terms of Service” keep Title Case | *review* | nothing: whether two labels name the same thing is meaning, and the Title Case pair is a deliberate exception to sentence case |
| Copy names the visible page, never "Allocator" | `lint/allocator.grit` | a UI string, JSX text or message holds the word Allocator |
| British spelling in visible copy | `lint/spelling.grit`; a lower-case one-word string (`title="color"`) and a `data-*` or other technical attribute value: *review* | UI text holds organize, authorize, recognize, favorite, behavior, advisor and the like; or color, center, gray in JSX text, a template, a visible attribute (`title`, `alt`, `placeholder`, `label`, `aria-*`), a toast or a capitalised string; or "the license"; or "authorization" in a sentence (URLs, a bare `"center"` prop, `text-center`, `authorization_code`, the `Authorization` header and an external value such as `"canceled"` pass) |
| Counted nouns go through `pluralize` | `lint/plural.grit`; irregular plurals (Category/Categories, match/matches, carries/carry): *review* | a hand-built `? "" : "s"` suffix whose condition compares a count with 1 or 2, in `app/` or `src/` outside `src/lib/utils.ts` (a technical suffix such as `secure ? "s" : ""` passes) |
| The sync state is "Changes waiting to sync" | `lint/sync-state.grit` | UI text says unsynced, pending, queued, unsent or local changes, "changes pending", "changes not yet synced", "waiting for sync" or "pending sync" |
| Domain nouns are capitalised, count-aware verbs, one name for one action, attach/detach only for Budgets, "unsaved" only for unpersisted edits | *review* | nothing: copy is judged by meaning, and a word list would flag what it must keep (over 200 strings hold a lower-case noun, most of them Dexie table names, persisted keys, "All budgets" or generic English) |
| A description earns its place: no instruction for a standard control, no restating the title | *review* | nothing: whether text repeats what the layout says is a judgement a pattern cannot make (D-039 fails on digits and click, tap, select, hover or hold in a `CardDescription`) |
| Motion: timed UI animations at most 300ms and `ease-out` (in a class) | `lint/motion.grit`; a transition with no explicit duration class, and motion set in script or a spring: *review* | a class string holds `duration-` over 300ms, also behind a variant (`duration-500`, `duration-[450ms]`, `duration-[0.5s]`, `hover:duration-700`), `ease-in`, `ease-in-out` or `ease-linear` |
| Type scale: `tracking-tight` at `text-lg` and larger, 11px text as `text-[0.6875rem]` | `lint/type-scale.grit` | a class string holds `text-[11px]` (also `md:text-[11px]`), or `tracking-tight` with `text-xs`, `text-sm`, `text-base` or an arbitrary rem or px size below 1.125rem (a line-height modifier such as `text-sm/relaxed` counts as its size), and no `text-lg` or larger base size |
| Motion: chart data intros 450ms, springs, reduced motion, `layout="position"`, `tabular-nums`, the `creative` token | *review*, plus the `@motion` tests of each decision | the decision's guard test fails (the rest: *review*, since a duration lives in a class, a variable or a spring and only a frame sample sees what plays) |
| Every modal has a `@motion` test (`expectModalMotion`) | `check:tests` `modals` | a `Dialog`, `Sheet` or `AlertDialog` component has none |
| Every test- or lint-enforced product decision has its guard (`docs/decisions.md`) | `check:tests` `guards`, also `bun run guards` | a guard is missing, doubled, skipped, wrongly placed, or a lint decision has no wired plugin |
| Test titles read `<subject>: <behaviour>`, with only a trailing `(D-NNN)` | `check:tests` `titles` | a title breaks the shape |
| Tests find elements by role, label and text | `check:tests` `selectors` | a test id, class, `data-*`, DOM shape or non-ARIA selector appears in a test or helper |
| A test that samples frames carries `@motion` | `check:tests` `motion` | it lacks the tag, or a hook samples |
| Domain tests import only the stable logic list | `check:tests` `imports` | an import is dynamic, unresolved or off the list |
| Every browser file is in one core CI group, and one animations group if it has `@motion` tests | `check:tests` `groups` | a file is in none or two, or a group filter matches nothing |
| Sabotage patches are named, apply cleanly and leave `tests/` alone | `check:tests` `proofs` | a patch is misnamed, stale or changes a test |
| Each guard was proven red once | `bun run prove-red` (run by hand), *review* | a guard that cannot fail is not caught |
| `src/logic` mutation score of at least 75% | `bun run mutation` (run by hand, not in CI) | the script exits 1 |
| A refactor changes no screen | `bun run equivalence` (run by hand, not in CI) | a difference no `--allow` entry explains |
| The test tools do what they claim | `bun test tests/tools` (in CI's `domain` job) | a planted spoof stops failing |
| Commit, branch and PR rules (`COMMIT.md`); a failing test is fixed in the code, not the test | *review*: whether an edited test reflects a behaviour change on purpose needs the requirement and the diff, and the commit, branch and PR workflow happens outside the source tree | nothing |
| Domain tests, test tools and scripts pass strict TypeScript checking | `bun types:check` (`tsconfig.tests.json`), in CI’s `checks` job | a type error in `tests/logic`, `tests/tools`, their imports or `scripts` (historical lint fixtures are read as text) |
