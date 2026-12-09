# Graph Report - t3-b2f4df73-c9b6c44d38b04069  (2026-12-10)

## Corpus Check
- 295 files · ~287,802 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2260 nodes · 8967 edges · 101 communities (92 shown, 9 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 154 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c165e6cd`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- auto-sync.ts
- google-drive.ts
- Tests README
- (month)/page.tsx
- budgets/[id]/page.tsx
- primitives.tsx
- trend-chart.tsx
- @playwright/test
- db.ts
- row-groups.tsx
- compilerOptions
- core/editors.e2e.ts
- export-import.ts
- Validator
- category-history-chart.tsx
- dependencies
- sidebar.tsx
- drive-sync.ts
- statement-rules.ts
- radix-ui
- alert-dialog.tsx
- Button
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- record-editor.tsx
- fixtures.ts
- record-creator.tsx
- records/page.tsx
- src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)
- cashflow-chart.tsx
- components.json
- importer/page.tsx
- collectTests
- transaction-checks.test.ts
- lib/locations.ts
- Monthly Budget
- workflows.e2e.ts
- scripts
- (month)/layout.tsx
- settings/page.tsx
- budget-editor.tsx
- Input
- formatter
- devDependencies
- pagination.tsx
- statements.ts
- Commands
- Next.js agent rules block ("This is NOT the Next.js you know")
- combobox.tsx
- optionalDependencies
- biome.json
- rules
- manifest.json
- app-sidebar.tsx
- cn
- Validation rule (ValidationError + Validator)
- data.ts
- formatter
- Records
- STYLE.md
- Domain docs (single-context layout)
- vite.config.ts
- use-sync-status.ts
- tsconfig.e2e.json
- style
- spending-calendar.tsx
- utils.ts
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
- record-places.test.ts
- statement-rule.tsx
- auto-sync.test.ts
- records.ts
- scripts/city-list.ts
- monthly-budget-usage.tsx
- animations/tables.e2e.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 338 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 124 edges
4. `react` - 101 edges
5. `formatCurrency()` - 83 edges
6. `UiIcon()` - 63 edges
7. `RecordCreatorDialog()` - 57 edges
8. `round2()` - 50 edges
9. `ValidationError` - 49 edges
10. `pluralize()` - 48 edges

## Surprising Connections (you probably didn't know these)
- `Finpoint Style Additions` --references--> `useApiFormErrors()`  [INFERRED]
  STYLE.md → src/hooks/use-api-form-errors.ts
- `Copy` --references--> `pluralize()`  [INFERRED]
  STYLE.md → src/lib/utils.ts
- `Finpoint Style Additions` --references--> `ValidationError`  [INFERRED]
  STYLE.md → src/logic/validate.ts
- `Boot()` --indirect_call--> `preloadCategoryIcons()`  [INFERRED]
  app/providers.tsx → src/components/icon.tsx
- `DataSettingsPage()` --indirect_call--> `syncDrive()`  [INFERRED]
  app/sync/page.tsx → src/logic/drive-sync.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Change-scoped required checks that always report** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Group matrix to gate and merged HTML report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_blob_report_merge, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Test file to CI group membership enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, tests_readme_areas, github_workflows_ci_ci [EXTRACTED 0.95]
- **CI browser test pipeline: setup, grouped runs, gated report merge** — github_actions_setup_action_setup, github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, _github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Change-scoped job skipping with required checks still reporting** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_required_checks [EXTRACTED 1.00]
- **Test group to gate to merged report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Every browser test file joins exactly one CI group, enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, github_workflows_ci_core_group, github_workflows_ci_animations_group, agents_verification_rules [INFERRED 0.95]

## Communities (101 total, 9 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.12
Nodes (37): AllocationRow, AnalyticsMonthRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, MonthlyBudgetRow, AnalyticsRecord, AnalyticsSummary, contribution() (+29 more)

### Community 1 - "auto-sync.ts"
Cohesion: 0.13
Nodes (32): AuthNeededError, ensureDriveTokenSilent(), hasFreshDriveToken(), isDriveConfigured(), armPushTimer(), cycle(), emit(), eventListeners (+24 more)

### Community 2 - "google-drive.ts"
Cohesion: 0.10
Nodes (26): AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), DriveAction, DriveFileMeta, ensureDriveToken() (+18 more)

### Community 3 - "Tests README"
Cohesion: 0.05
Nodes (45): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update . (+37 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.13
Nodes (24): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+16 more)

### Community 5 - "budgets/[id]/page.tsx"
Cohesion: 0.09
Nodes (59): BudgetPage(), getCategoryData(), Legend(), outsideKey(), BudgetProgressChart(), OUTSIDE, BudgetRecordsSheet(), byRecordDay (+51 more)

### Community 6 - "primitives.tsx"
Cohesion: 0.11
Nodes (36): AlertAction(), CardAction(), ComboboxCollection(), ComboboxGroup(), ComboboxLabel(), CommandShortcut(), DropdownMenu(), DropdownMenuCheckboxItem() (+28 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.17
Nodes (15): bar(), BarChart(), BarSeries, PAD, ChartFrame(), ChartSize, ReadoutRows(), DailySpendingChart() (+7 more)

### Community 8 - "@playwright/test"
Cohesion: 0.13
Nodes (9): @playwright/test, cardTitles, expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), card(), chartTooltip, overview, overviewCharts (+1 more)

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (16): dexie, fake-indexeddb, xlsx, CategoryRow, DB_NAME, DB_VERSION, MetaRow, SettingsRow (+8 more)

### Community 10 - "row-groups.tsx"
Cohesion: 0.10
Nodes (43): framer-motion, react-dom, @tanstack/react-table, AllocateBar(), Sparkline(), DetailSummary(), DetailSummaryItem(), Delta (+35 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.08
Nodes (23): Editor, editors, editors, locationWorkspace(), longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet() (+15 more)

### Community 13 - "export-import.ts"
Cohesion: 0.06
Nodes (68): db, FinpointDB, withoutActionModes(), DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, brokenReferences(), clearAllData(), downloadExport() (+60 more)

### Community 14 - "Validator"
Cohesion: 0.23
Nodes (19): updateAccount(), validateBudget(), cleanInput(), allocationOutcome(), dismissDuplicatePair(), eligible(), fixDuplicates(), pairIds() (+11 more)

### Community 15 - "category-history-chart.tsx"
Cohesion: 0.16
Nodes (19): aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick(), monthTotal(), prepareMonths() (+11 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "sidebar.tsx"
Cohesion: 0.09
Nodes (29): AppearanceSwitch(), SidebarContent(), SidebarContext, SidebarContextProps, SidebarFooter(), SidebarGroup(), SidebarGroupAction(), SidebarGroupContent() (+21 more)

### Community 18 - "drive-sync.ts"
Cohesion: 0.30
Nodes (16): downloadBackupFile(), driveFetch(), findBackupFile(), getClockSkewMs(), getFileMeta(), uploadBackupFile(), SEED_HASH_KEY, hasCustomSettings() (+8 more)

### Community 19 - "statement-rules.ts"
Cohesion: 0.13
Nodes (18): CategoryInput, checkReferences(), createCategory(), updateCategory(), TREATMENT_VALUES, byCreation(), conditionPattern(), deleteStatementRule() (+10 more)

### Community 20 - "radix-ui"
Cohesion: 0.17
Nodes (13): class-variance-authority, radix-ui, AppHeader(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldSeparator() (+5 more)

### Community 21 - "alert-dialog.tsx"
Cohesion: 0.34
Nodes (12): DriveOverwriteConfirmation(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter(), AlertDialogHeader() (+4 more)

### Community 22 - "Button"
Cohesion: 0.10
Nodes (44): RecordCreatorHost(), react, react-day-picker, AmountField(), format(), Props, ComboboxField(), DateField() (+36 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.06
Nodes (30): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+22 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.11
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.10
Nodes (41): descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES, Clue, companionsOf() (+33 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.13
Nodes (11): desktopOnly, bounds(), contained(), expectWheelScrollsPageWhileOpen(), containedFooter(), expectDropdownPreservesScroll(), expectPointerCursor(), scrollWithInput() (+3 more)

### Community 29 - "record-editor.tsx"
Cohesion: 0.25
Nodes (23): allocatedOf(), AllocationList(), PreviewHeader(), PreviewItem(), PreviewRoute(), PreviewSection(), PreviewSections(), PreviewStop() (+15 more)

### Community 30 - "fixtures.ts"
Cohesion: 0.12
Nodes (22): denseCardConsumers, Child, october, september, PREMATURE, routeReady, titles, installDateOnly() (+14 more)

### Community 31 - "record-creator.tsx"
Cohesion: 0.18
Nodes (22): AllocationMismatch(), AllocationEditCard(), BankMark(), RecordCreatorDialog(), RecordEditForm(), CategoryField(), LocationField(), RuleSuggestions() (+14 more)

### Community 32 - "records/page.tsx"
Cohesion: 0.08
Nodes (82): AccountPage(), AccountCard(), AccountRow, AccountsPage(), CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader() (+74 more)

### Community 33 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.15
Nodes (17): app/**/page.tsx, Background Drive sync, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Interactive routes are "use client" (search params via next/navigation), src/logic/* (domain reads and operations), (month) route-group shell (Overview + Monthly Records), Pages take no props (+9 more)

### Community 34 - "cashflow-chart.tsx"
Cohesion: 0.27
Nodes (10): CashflowChart(), CashflowPoint, SurplusPoint, TotalSpendingChart(), TrendChart(), FILTER_KEYS, RecordsSheetFilters, useRecordsSheet() (+2 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "importer/page.tsx"
Cohesion: 0.20
Nodes (25): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step(), BANKS, ensureAccount(), combine(), dbsDescriptionKey() (+17 more)

### Community 37 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.22
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "lib/locations.ts"
Cohesion: 0.05
Nodes (50): LocationInput, LocationLevels(), LocationOption, LocationTree, CITY_LIST, cityCountriesOf(), countries(), COUNTRY_NAMES() (+42 more)

### Community 40 - "Monthly Budget"
Cohesion: 0.18
Nodes (16): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+8 more)

### Community 41 - "workflows.e2e.ts"
Cohesion: 0.20
Nodes (3): DBS_VALID, money(), previewAllocation()

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "(month)/layout.tsx"
Cohesion: 0.22
Nodes (12): MonthLayout(), MonthHeaderPortal(), MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, useMonthParams(), armMonthTransition(), Replace (+4 more)

### Community 44 - "settings/page.tsx"
Cohesion: 0.17
Nodes (28): metadata, PrivacyPage(), SECTIONS, DefaultLocationCard(), learnedSignals(), SettingsPage(), COUNT_ROWS, DataSettingsPage() (+20 more)

### Community 45 - "budget-editor.tsx"
Cohesion: 0.24
Nodes (31): sonner, @tanstack/react-form, AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog(), COLOURS, MonthlyBudgetDialog(), PendingStatementDialog() (+23 more)

### Community 46 - "Input"
Cohesion: 0.22
Nodes (10): PaginationHeader(), InputGroupAddon(), inputGroupAddonVariants, inputGroupButtonVariants, InputGroupInput(), InputGroupText(), InputGroupTextarea(), Input() (+2 more)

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
Cohesion: 0.08
Nodes (49): AccountRow, StatementRow, round2(), AccountActivity, NO_ACTIVITY, descriptionAnchors(), DuplicateGroup, DuplicateStatement (+41 more)

### Community 51 - "Commands"
Cohesion: 0.20
Nodes (11): Agent Behavior, Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands (+3 more)

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.18
Nodes (9): app/api/auth/* Route Handlers, bun test, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Domain and importer tests (Dexie with in-memory IndexedDB), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173) (+1 more)

### Community 53 - "combobox.tsx"
Cohesion: 0.21
Nodes (20): @base-ui/react, Props, PlaceInput(), PeopleField(), Props, SuggestedInput(), ComboboxChip(), ComboboxChips() (+12 more)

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

### Community 58 - "app-sidebar.tsx"
Cohesion: 0.07
Nodes (66): POST(), POST(), POST(), metadata, RootLayout(), viewport, ReviewLinks(), NotFound() (+58 more)

### Community 59 - "cn"
Cohesion: 0.10
Nodes (27): lucide-react, ComboboxSeparator(), CommandSeparator(), FieldSet(), FieldTitle(), Item(), ItemActions(), ItemContent() (+19 more)

### Community 60 - "Validation rule (ValidationError + Validator)"
Cohesion: 0.50
Nodes (4): Old Laravel Api/*Controller mapping, Laravel-shaped { field: string[] } error maps, ValidationError, Validator

### Community 61 - "data.ts"
Cohesion: 0.15
Nodes (20): BudgetRecordRow, BudgetRow, DuplicateDismissalRow, LocationRow, buildDense(), buildEmpty(), buildPopulated(), cycle() (+12 more)

### Community 62 - "formatter"
Cohesion: 0.25
Nodes (8): formatter, attributePosition, enabled, formatWithErrors, indentStyle, indentWidth, lineEnding, lineWidth

### Community 63 - "Records"
Cohesion: 0.32
Nodes (8): Allocator, Budgets, Categories, Dashboard, Statement-allocation-record model, Monthly Budgets, Records, Statement importer

### Community 64 - "STYLE.md"
Cohesion: 0.17
Nodes (13): APIs, Arguments, And Props, Code Style, Consistency, Copy, Core, Earning Its Place, Finpoint Style Additions, Grouping And Order (+5 more)

### Community 65 - "Domain docs (single-context layout)"
Cohesion: 0.33
Nodes (7): Agent skills, CONTEXT.md, Domain docs (single-context layout), Domain Language, Issue tracker (local specs and tickets), .scratch/ local work tracking, String primary keys (not auto-increment)

### Community 66 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

### Community 67 - "use-sync-status.ts"
Cohesion: 0.60
Nodes (4): useSyncStatus(), getSyncSnapshot(), subscribeSync(), SyncSnapshot

### Community 68 - "tsconfig.e2e.json"
Cohesion: 0.29
Nodes (6): ./tsconfig.json, compilerOptions, incremental, exclude, extends, include

### Community 69 - "style"
Cohesion: 0.33
Nodes (6): style, noNamespace, noNonNullAssertion, useArrayLiterals, useAsConstAssertion, useBlockStatements

### Community 70 - "spending-calendar.tsx"
Cohesion: 0.29
Nodes (9): compact(), heat(), INK, LEVELS, quantile(), rampCap(), SpendingCalendar(), STRENGTH (+1 more)

### Community 71 - "utils.ts"
Cohesion: 0.15
Nodes (32): CandidatePage, CandidateResults(), PendingCard(), BUDGET_STATES, BudgetCard(), BudgetsPage(), BudgetState, formatBudgetDateWindow() (+24 more)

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

### Community 95 - "record-places.test.ts"
Cohesion: 0.15
Nodes (13): RecordRow, at(), decided(), placed(), record(), statement(), Typed, decided() (+5 more)

### Community 96 - "statement-rule.tsx"
Cohesion: 0.10
Nodes (42): CategoriesPage(), CategoryDialogState, CategoryGroup(), CategoryRow(), DefaultMonthlyBudget(), SECTIONS, Rule, RuleSentence() (+34 more)

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "records.ts"
Cohesion: 0.08
Nodes (45): luxon, asPending(), compareRecords(), attachBudgetRecord(), BudgetDetail, BudgetFilters, budgetProgress(), budgetSpent() (+37 more)

### Community 100 - "scripts/city-list.ts"
Cohesion: 0.18
Nodes (9): byCountry, byName, cities, City, cityStates, data, kept, regions (+1 more)

### Community 104 - "monthly-budget-usage.tsx"
Cohesion: 0.60
Nodes (4): arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem

### Community 106 - "animations/tables.e2e.ts"
Cohesion: 0.16
Nodes (20): denseRowConsumers, expectConsumerEntrance(), populatedConsumers, expectVisibleBackdrop(), attachSamplingFailure(), expectModalEntrance(), expectModalExit(), expectPopupEntrance() (+12 more)

## Knowledge Gaps
- **84 isolated node(s):** `@fontsource-variable/inter`, `shadcn`, `tailwindcss`, `tw-animate-css`, `@biomejs/biome` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 693 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `(month)/page.tsx`, `budgets/[id]/page.tsx`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `category-history-chart.tsx`, `sidebar.tsx`, `radix-ui`, `alert-dialog.tsx`, `Button`, `record-editor.tsx`, `record-creator.tsx`, `records/page.tsx`, `importer/page.tsx`, `lib/locations.ts`, `settings/page.tsx`, `budget-editor.tsx`, `Input`, `pagination.tsx`, `combobox.tsx`, `app-sidebar.tsx`, `spending-calendar.tsx`, `utils.ts`, `statement-rule.tsx`, `monthly-budget-usage.tsx`?**
  _High betweenness centrality (0.104) - this node is a cross-community bridge._
- **What connects `@fontsource-variable/inter`, `shadcn`, `tailwindcss` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12179487179487179 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Button` to `(month)/page.tsx`, `budgets/[id]/page.tsx`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `category-history-chart.tsx`, `sidebar.tsx`, `radix-ui`, `alert-dialog.tsx`, `package.json`, `record-editor.tsx`, `record-creator.tsx`, `records/page.tsx`, `importer/page.tsx`, `lib/locations.ts`, `(month)/layout.tsx`, `settings/page.tsx`, `budget-editor.tsx`, `Input`, `pagination.tsx`, `combobox.tsx`, `app-sidebar.tsx`, `cn`, `use-sync-status.ts`, `spending-calendar.tsx`, `utils.ts`, `statement-rule.tsx`, `monthly-budget-usage.tsx`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Should `auto-sync.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12834224598930483 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `app-sidebar.tsx`?**
  _High betweenness centrality (0.059) - this node is a cross-community bridge._
- **Should `google-drive.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1010752688172043 - nodes in this community are weakly interconnected._