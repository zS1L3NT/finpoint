# Graph Report - ai-record-statement-pre-5f138a96d9227cc6  (2026-12-07)

## Corpus Check
- 292 files · ~249,731 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2220 nodes · 8620 edges · 102 communities (92 shown, 10 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 139 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `72cc588b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- Button
- accounts/page.tsx
- Tests README
- app-sidebar.tsx
- amount-filter.tsx
- date-range.tsx
- combobox.tsx
- @playwright/test
- db.ts
- lib/motion.ts
- compilerOptions
- core/editors.e2e.ts
- auth-vault.ts
- Validator
- statements.ts
- dependencies
- budgets/[id]/page.tsx
- category-filter.tsx
- allocator/page.tsx
- export-import.ts
- utils.ts
- importer/page.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- spending-calendar.tsx
- workflows.e2e.ts
- trend-chart.tsx
- primitives.tsx
- UI layer (app pages + components)
- test-data.ts
- components.json
- categories.ts
- duplicates/page.tsx
- transaction-checks.test.ts
- budgets/[id]/page.tsx
- STYLE.md
- providers.tsx
- scripts
- sync/page.tsx
- cn
- icon.tsx
- collectTests
- formatter
- devDependencies
- pagination.tsx
- statements.ts
- Commands
- Next.js agent rules block ("This is NOT the Next.js you know")
- auto-sync.ts
- optionalDependencies
- biome.json
- rules
- manifest.json
- duplicates.ts
- duplicates.test.ts
- AllocatorPage
- data.ts
- formatter
- Records
- Validation rule (ValidationError + Validator)
- Domain docs (single-context layout)
- (month)/page.tsx
- round2
- tsconfig.e2e.json
- style
- support/motion.ts
- STYLE.md
- Finpoint icon concept
- Finpoint icon with charcoal shadow
- Issue tracker: Local Markdown
- Finpoint
- Domain docs
- Local Markdown Issue Tracker
- Google Drive sync
- F monogram icon
- JPG favicon icon
- PNG favicon icon
- SVG favicon icon
- F monogram icon
- F monogram icon
- Finpoint app icon
- Domain Documentation Conflicts
- Conventions
- Unrestricted crawler policy
- Generated demo data
- Progressive Web Application
- history.tsx
- budgets.ts
- fixtures.ts
- auto-sync.test.ts
- (month)/layout.tsx
- core/routes.e2e.ts
- vite.config.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 332 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 122 edges
4. `react` - 99 edges
5. `formatCurrency()` - 82 edges
6. `UiIcon()` - 62 edges
7. `RecordCreatorDialog()` - 59 edges
8. `round2()` - 49 edges
9. `AllocatorPendingPage()` - 48 edges
10. `ValidationError` - 46 edges

## Surprising Connections (you probably didn't know these)
- `Finpoint Style Additions` --references--> `ValidationError`  [INFERRED]
  STYLE.md → src/logic/validate.ts
- `Finpoint Style Additions` --references--> `useApiFormErrors()`  [INFERRED]
  STYLE.md → src/hooks/use-api-form-errors.ts
- `Copy` --references--> `pluralize()`  [INFERRED]
  STYLE.md → src/lib/utils.ts
- `setup composite action` --implements--> `frozen production bundles (app 5273, harness 5274)`  [INFERRED]
  .github/actions/setup/action.yml → tests/README.md
- `animations-group matrix job` --references--> `Animations tier (tests/animations)`  [INFERRED]
  .github/workflows/ci.yml → tests/README.md

## Import Cycles
- 2-file cycle: `src/components/dialogs/record-editor.tsx -> src/components/dialogs/statement.tsx -> src/components/dialogs/record-editor.tsx`

## Hyperedges (group relationships)
- **Change-scoped required checks that always report** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Group matrix to gate and merged HTML report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_blob_report_merge, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Test file to CI group membership enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, tests_readme_areas, github_workflows_ci_ci [EXTRACTED 0.95]
- **CI browser test pipeline: setup, grouped runs, gated report merge** — github_actions_setup_action_setup, github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, _github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Change-scoped job skipping with required checks still reporting** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_required_checks [EXTRACTED 1.00]
- **Test group to gate to merged report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Every browser test file joins exactly one CI group, enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, github_workflows_ci_core_group, github_workflows_ci_animations_group, agents_verification_rules [INFERRED 0.95]

## Communities (102 total, 10 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.15
Nodes (32): AnalyticsMonthRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, AnalyticsRecord, summarize(), avg(), buildCashflowHistory(), buildCategories() (+24 more)

### Community 1 - "Button"
Cohesion: 0.06
Nodes (150): CandidateResults(), PendingCard(), sonner, @tanstack/react-form, AllocationMismatch(), AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog() (+142 more)

### Community 2 - "accounts/page.tsx"
Cohesion: 0.16
Nodes (22): AccountRow, AccountsPage(), BUDGET_STATES, BudgetCard(), BudgetsPage(), BudgetState, formatBudgetDateWindow(), CategoriesPage() (+14 more)

### Community 3 - "Tests README"
Cohesion: 0.05
Nodes (45): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update . (+37 more)

### Community 4 - "app-sidebar.tsx"
Cohesion: 0.17
Nodes (29): AccountCard(), ReviewLinks(), NotFound(), AppearanceOption, APPEARANCES, AppSidebar(), SyncDot(), SYSTEM_APPEARANCE (+21 more)

### Community 5 - "amount-filter.tsx"
Cohesion: 0.23
Nodes (23): RecordSearchSheet(), WIDEN, StatementOption(), StatementSearchSheet(), AmountFilter(), AmountRange, COMPARISONS, describe() (+15 more)

### Community 6 - "date-range.tsx"
Cohesion: 0.12
Nodes (24): lucide-react, react-day-picker, DateField(), Props, DateRangeValue, formatRange(), Props, parseValue() (+16 more)

### Community 7 - "combobox.tsx"
Cohesion: 0.16
Nodes (22): @base-ui/react, Props, PeopleField(), Props, ComboboxChip(), ComboboxChips(), ComboboxChipsInput(), ComboboxClear() (+14 more)

### Community 8 - "@playwright/test"
Cohesion: 0.13
Nodes (9): @playwright/test, cardTitles, expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), card(), chartTooltip, overview, overviewCharts (+1 more)

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (16): dexie, fake-indexeddb, xlsx, DB_NAME, DB_VERSION, MetaRow, SettingsRow, base (+8 more)

### Community 10 - "lib/motion.ts"
Cohesion: 0.10
Nodes (41): framer-motion, @tanstack/react-table, AllocateBar(), Sparkline(), DetailSummary(), DetailSummaryItem(), DataTable(), PaginatedDataTable() (+33 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.08
Nodes (24): Editor, editors, editors, longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), expectVisibleBackdrop() (+16 more)

### Community 13 - "auth-vault.ts"
Cohesion: 0.29
Nodes (14): POST(), POST(), POST(), jose, AUTH_COOKIE_NAME, authCookie(), authCookieConfig(), clientIp() (+6 more)

### Community 14 - "Validator"
Cohesion: 0.21
Nodes (21): handleSubmit(), asPending(), updateAccount(), createBudget(), validateBudget(), cleanInput(), dismissDuplicatePair(), restoreDuplicatePair() (+13 more)

### Community 15 - "statements.ts"
Cohesion: 0.13
Nodes (28): duplicateStatementIds(), getRecord(), dayDifference(), ensureCanReplace(), maskDescription(), ReplacementAllocation, replacementComparison(), replacementReason() (+20 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "budgets/[id]/page.tsx"
Cohesion: 0.09
Nodes (32): BudgetPage(), detach(), getCategoryData(), Legend(), outsideKey(), RecordsPage(), nextConfig, next (+24 more)

### Community 18 - "category-filter.tsx"
Cohesion: 0.28
Nodes (13): CategoryFilter(), CategoryFilterItem(), Command(), CommandEmpty(), CommandGroup(), CommandInput(), CommandItem(), CommandList() (+5 more)

### Community 19 - "allocator/page.tsx"
Cohesion: 0.18
Nodes (22): AccountPage(), StatementsPage(), StatementDialog(), amountTone(), StatementAmount(), StatementBadges(), StatementRow, StatementTableOptions (+14 more)

### Community 20 - "export-import.ts"
Cohesion: 0.16
Nodes (16): FinpointDB, withoutActionModes(), brokenReferences(), monthlyBudgetFields(), parseImportFile(), SYNC_TABLES, TableName, TABLES (+8 more)

### Community 21 - "utils.ts"
Cohesion: 0.13
Nodes (18): class-variance-authority, radix-ui, react, PaginationHeader(), Alert(), AlertAction(), alertVariants, InputGroupInput() (+10 more)

### Community 22 - "importer/page.tsx"
Cohesion: 0.09
Nodes (53): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step(), metadata, PrivacyPage(), SECTIONS, learnedSignals() (+45 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.07
Nodes (29): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+21 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.10
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.07
Nodes (56): Rule, RuleSentence(), StatementRulesPage(), ruleValueLabel(), MonthlyBudgetRow, byCreation(), conditionPattern(), deleteStatementRule() (+48 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.19
Nodes (8): bounds(), contained(), expectWheelScrollsPageWhileOpen(), containedFooter(), expectDropdownPreservesScroll(), expectPointerCursor(), scrollWithInput(), settledOverlayAlpha()

### Community 29 - "spending-calendar.tsx"
Cohesion: 0.29
Nodes (9): compact(), heat(), INK, LEVELS, quantile(), rampCap(), SpendingCalendar(), STRENGTH (+1 more)

### Community 30 - "workflows.e2e.ts"
Cohesion: 0.18
Nodes (4): StatementRule, DBS_VALID, money(), previewAllocation()

### Community 31 - "trend-chart.tsx"
Cohesion: 0.13
Nodes (21): bar(), BarChart(), BarSeries, PAD, OUTSIDE, ChartFrame(), ChartSize, ReadoutRows() (+13 more)

### Community 32 - "primitives.tsx"
Cohesion: 0.09
Nodes (58): DriveOverwriteConfirmation(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter(), AlertDialogHeader() (+50 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.15
Nodes (17): app/**/page.tsx, Background Drive sync, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Interactive routes are "use client" (search params via next/navigation), src/logic/* (domain reads and operations), (month) route-group shell (Overview + Monthly Records), Pages take no props (+9 more)

### Community 34 - "test-data.ts"
Cohesion: 0.14
Nodes (19): DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, EXPORT_VERSION, FinpointExport, SEED_HASH_KEY, BANK_BLURB, between(), CATEGORIES (+11 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "categories.ts"
Cohesion: 0.31
Nodes (7): attach(), attachBudgetRecord(), CategoryInput, checkReferences(), createCategory(), updateCategory(), TREATMENT_VALUES

### Community 37 - "duplicates/page.tsx"
Cohesion: 0.15
Nodes (31): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPendingPage(), CandidatePage (+23 more)

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.20
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "budgets/[id]/page.tsx"
Cohesion: 0.11
Nodes (17): Account, Allocation, AnalyticsSummary, AnalyticsTreatment, Appearance, Budget, Category, CategoryWithChildren (+9 more)

### Community 40 - "STYLE.md"
Cohesion: 0.18
Nodes (16): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+8 more)

### Community 41 - "providers.tsx"
Cohesion: 0.13
Nodes (24): metadata, RootLayout(), viewport, Boot(), Providers(), preloadCategoryIcons(), Toaster(), Appearance (+16 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "sync/page.tsx"
Cohesion: 0.10
Nodes (33): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+25 more)

### Community 44 - "cn"
Cohesion: 0.09
Nodes (42): AppHeader(), AppearanceSwitch(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldSeparator(), ItemSeparator() (+34 more)

### Community 45 - "icon.tsx"
Cohesion: 0.24
Nodes (8): DynamicUiIcon(), ICON_NAMES, iconNameSet, loadedIcons, loadIcon(), loadingIcons, normalize(), ICONS

### Community 46 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 47 - "formatter"
Cohesion: 0.15
Nodes (13): arrowParentheses, bracketSameLine, bracketSpacing, jsxQuoteStyle, quoteProperties, quoteStyle, semicolons, trailingCommas (+5 more)

### Community 48 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, babel-plugin-react-compiler, @biomejs/biome, fake-indexeddb, @playwright/test, @tailwindcss/postcss, @types/luxon, @types/node (+5 more)

### Community 49 - "pagination.tsx"
Cohesion: 0.38
Nodes (11): pageHref(), pageWindow(), PaginationFooter(), Pagination(), PaginationContent(), PaginationEllipsis(), PaginationItem(), PaginationLink() (+3 more)

### Community 50 - "statements.ts"
Cohesion: 0.12
Nodes (30): CategoryRow, db, RecordRow, locationLabel(), flagParam(), listParam(), looseFlagParam(), numberParam() (+22 more)

### Community 51 - "Commands"
Cohesion: 0.20
Nodes (11): Agent Behavior, Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands (+3 more)

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.18
Nodes (9): app/api/auth/* Route Handlers, bun test, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Domain and importer tests (Dexie with in-memory IndexedDB), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173) (+1 more)

### Community 53 - "auto-sync.ts"
Cohesion: 0.08
Nodes (64): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), downloadBackupFile(), DriveAction, driveFetch() (+56 more)

### Community 54 - "optionalDependencies"
Cohesion: 0.29
Nodes (7): optionalDependencies, lightningcss-linux-x64-gnu, lightningcss-win32-x64-msvc, @rollup/rollup-linux-x64-gnu, @rollup/rollup-win32-x64-msvc, @tailwindcss/oxide-linux-x64-gnu, @tailwindcss/oxide-win32-x64-msvc

### Community 55 - "biome.json"
Cohesion: 0.18
Nodes (10): source, assist, actions, files, includes, linter, enabled, overrides (+2 more)

### Community 56 - "rules"
Cohesion: 0.18
Nodes (11): noAdjacentSpacesInRegex, noBannedTypes, noExtraBooleanCast, noUselessCatch, noUselessThisAlias, noUselessTypeConstraint, rules, noFloatingPromises (+3 more)

### Community 57 - "manifest.json"
Cohesion: 0.20
Nodes (9): background_color, description, display, icons, name, scope, short_name, start_url (+1 more)

### Community 58 - "duplicates.ts"
Cohesion: 0.20
Nodes (17): allocationOutcome(), descriptionAnchors(), DuplicateGroup, duplicateGroups(), DuplicateStatement, eligible(), fixDuplicates(), FixDuplicatesInput (+9 more)

### Community 59 - "duplicates.test.ts"
Cohesion: 0.12
Nodes (17): StatementRow, digestSnapshot(), hashLegacySnapshot(), hashSnapshot(), Snapshot, payees(), statement(), input (+9 more)

### Community 60 - "AllocatorPage"
Cohesion: 0.20
Nodes (10): AllocatorPage(), rowCheckbox(), setIds(), toggleStatement(), SelectionBar(), WorkflowTabs(), useDefaultFilterEndDateToday(), useDefaultFilterStartDate() (+2 more)

### Community 61 - "data.ts"
Cohesion: 0.15
Nodes (18): BudgetRecordRow, BudgetRow, DuplicateDismissalRow, buildDense(), buildEmpty(), buildPopulated(), cycle(), DEFAULT_SETTINGS (+10 more)

### Community 62 - "formatter"
Cohesion: 0.25
Nodes (8): formatter, attributePosition, enabled, formatWithErrors, indentStyle, indentWidth, lineEnding, lineWidth

### Community 63 - "Records"
Cohesion: 0.32
Nodes (8): Allocator, Budgets, Categories, Dashboard, Statement-allocation-record model, Monthly Budgets, Records, Statement importer

### Community 64 - "Validation rule (ValidationError + Validator)"
Cohesion: 0.50
Nodes (4): Old Laravel Api/*Controller mapping, Laravel-shaped { field: string[] } error maps, ValidationError, Validator

### Community 65 - "Domain docs (single-context layout)"
Cohesion: 0.33
Nodes (7): Agent skills, CONTEXT.md, Domain docs (single-context layout), Domain Language, Issue tracker (local specs and tickets), .scratch/ local work tracking, String primary keys (not auto-increment)

### Community 66 - "(month)/page.tsx"
Cohesion: 0.10
Nodes (38): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+30 more)

### Community 67 - "round2"
Cohesion: 0.28
Nodes (10): AccountRow, AllocationRow, round2(), AccountActivity, NO_ACTIVITY, AllocationTally, pendingStatementIds(), tallyAllocations() (+2 more)

### Community 68 - "tsconfig.e2e.json"
Cohesion: 0.29
Nodes (6): ./tsconfig.json, compilerOptions, incremental, exclude, extends, include

### Community 69 - "style"
Cohesion: 0.33
Nodes (6): style, noNamespace, noNonNullAssertion, useArrayLiterals, useAsConstAssertion, useBlockStatements

### Community 70 - "support/motion.ts"
Cohesion: 0.16
Nodes (13): desktopOnly, attachSamplingFailure(), expectPopupEntrance(), matrixIsIdentity(), MotionFrame, MotionPose, poseIsIdentity(), RowAnimationSample (+5 more)

### Community 71 - "STYLE.md"
Cohesion: 0.17
Nodes (13): APIs, Arguments, And Props, Code Style, Consistency, Copy, Core, Earning Its Place, Finpoint Style Additions, Grouping And Order (+5 more)

### Community 72 - "Finpoint icon concept"
Cohesion: 0.40
Nodes (5): Finpoint icon concept, Charcoal shadow halo, Circular point, Rounded F monogram, Off-white icon fill

### Community 73 - "Finpoint icon with charcoal shadow"
Cohesion: 0.40
Nodes (5): Finpoint icon with charcoal shadow, Charcoal shadow halo, Circular point, Rounded F monogram, Off-white icon fill

### Community 74 - "Issue tracker: Local Markdown"
Cohesion: 0.40
Nodes (4): Files, Issue tracker: Local Markdown, Skill operations, Status and dependencies

### Community 75 - "Finpoint"
Cohesion: 0.50
Nodes (4): Finpoint, Circular point, Rounded F monogram, Off-white icon fill

### Community 76 - "Domain docs"
Cohesion: 0.50
Nodes (3): Before exploration, Domain docs, Writing

### Community 77 - "Local Markdown Issue Tracker"
Cohesion: 0.50
Nodes (4): Local Tracker Operations, Spec and Ticket Files, Ticket Lifecycle, Local Markdown Issue Tracker

### Community 79 - "Google Drive sync"
Cohesion: 0.50
Nodes (4): Google Drive sync, JSON backup and restore, Local-first finance tracking, Sync conflict handling

### Community 80 - "F monogram icon"
Cohesion: 0.67
Nodes (3): Circular dot beside F, Rounded F letterform, F monogram icon

### Community 81 - "JPG favicon icon"
Cohesion: 0.67
Nodes (3): JPG favicon dot, JPG favicon F letterform, JPG favicon icon

### Community 82 - "PNG favicon icon"
Cohesion: 0.67
Nodes (3): PNG favicon dot, PNG favicon F letterform, PNG favicon icon

### Community 83 - "SVG favicon icon"
Cohesion: 0.67
Nodes (3): SVG favicon dot, SVG favicon F letterform, SVG favicon icon

### Community 84 - "F monogram icon"
Cohesion: 0.67
Nodes (3): Circular dot beside F, Rounded F letterform, F monogram icon

### Community 85 - "F monogram icon"
Cohesion: 0.67
Nodes (3): Circular dot beside F, Rounded F letterform, F monogram icon

### Community 94 - "history.tsx"
Cohesion: 0.33
Nodes (7): getStoredHistory(), getValidHistory(), HistoryContext, HistoryItem, HistoryProvider(), normaliseUrl(), withoutTrailingSelf()

### Community 95 - "budgets.ts"
Cohesion: 0.22
Nodes (13): AnalyticsSummary, compareRecords(), contribution(), BudgetDetail, BudgetFilters, budgetProgress(), budgetSpent(), getBudget() (+5 more)

### Community 96 - "fixtures.ts"
Cohesion: 0.36
Nodes (8): assertSeeded(), checkSeededMarker(), countStore(), seedInBrowser(), seedWorkspace(), STORE_NAMES, waitForBoot(), WorkspaceFixtures

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 100 - "(month)/layout.tsx"
Cohesion: 0.13
Nodes (19): MonthLayout(), luxon, react-dom, MonthHeaderPortal(), MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, useMonthParams() (+11 more)

### Community 102 - "core/routes.e2e.ts"
Cohesion: 0.12
Nodes (22): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, Child, october, september, PREMATURE (+14 more)

### Community 107 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

## Knowledge Gaps
- **84 isolated node(s):** `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)`, `gitmoji.dev`, `Test areas (one file per area)` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 690 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `Button`, `accounts/page.tsx`, `app-sidebar.tsx`, `amount-filter.tsx`, `date-range.tsx`, `combobox.tsx`, `lib/motion.ts`, `budgets/[id]/page.tsx`, `category-filter.tsx`, `allocator/page.tsx`, `utils.ts`, `importer/page.tsx`, `suggestions.ts`, `spending-calendar.tsx`, `trend-chart.tsx`, `primitives.tsx`, `duplicates/page.tsx`, `sync/page.tsx`, `icon.tsx`, `pagination.tsx`, `AllocatorPage`, `(month)/page.tsx`?**
  _High betweenness centrality (0.081) - this node is a cross-community bridge._
- **What connects `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14962121212121213 - nodes in this community are weakly interconnected._
- **Why does `react` connect `utils.ts` to `Button`, `accounts/page.tsx`, `app-sidebar.tsx`, `amount-filter.tsx`, `date-range.tsx`, `combobox.tsx`, `lib/motion.ts`, `budgets/[id]/page.tsx`, `category-filter.tsx`, `allocator/page.tsx`, `importer/page.tsx`, `package.json`, `suggestions.ts`, `spending-calendar.tsx`, `trend-chart.tsx`, `primitives.tsx`, `duplicates/page.tsx`, `providers.tsx`, `sync/page.tsx`, `cn`, `icon.tsx`, `pagination.tsx`, `(month)/page.tsx`, `history.tsx`, `(month)/layout.tsx`?**
  _High betweenness centrality (0.075) - this node is a cross-community bridge._
- **Should `Button` be split into smaller, more focused modules?**
  _Cohesion score 0.055082897033158815 - nodes in this community are weakly interconnected._
- **Why does `@playwright/test` connect `@playwright/test` to `fixtures.ts`, `core/routes.e2e.ts`, `support/motion.ts`, `core/editors.e2e.ts`, `package.json`, `ledger.e2e.ts`, `core/components.e2e.ts`, `workflows.e2e.ts`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Should `Tests README` be split into smaller, more focused modules?**
  _Cohesion score 0.05446853516657853 - nodes in this community are weakly interconnected._